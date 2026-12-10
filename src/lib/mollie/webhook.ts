import "server-only";
import type { PaymentResponse, SubscriptionResponse } from "mollie-api-typescript/models";
import { ClientError } from "mollie-api-typescript/models/errors";
import { brand } from "@/config/brand";
import { findPlan, type Plan } from "@/config/pricing";
import { createAdminClient } from "@/lib/supabase/admin";
import { databaseError } from "@/lib/security/http";
import { cents, getMollie, membershipId, metadataString, money, planFromAmount, planInterval, subscriptionSnapshot, webhookUrl } from "./client";

type Applied = { duplicate: boolean; first_payment: boolean; refund_confirmed: boolean; refunded: boolean; membership_id: string | null };
export type MollieResult = { ignored: true } | (Applied & { ignored: false; dossierId: string; failure: unknown });

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: string | null) => value && uuidPattern.test(value) ? value : null;
type Mollie = ReturnType<typeof getMollie>;

async function dossierBy(column: "id" | "membership_id", value: string) {
  const { data, error } = await createAdminClient().from("dossiers").select("id,current_period_end").eq(column, value).maybeSingle();
  databaseError(error);
  return data as { id: string; current_period_end: string | null } | null;
}

/** Le premier renouvellement a lieu une période après le paiement, au dernier jour du mois si ce jour n’existe pas. */
export function renewalDate(paidAt: string, months: number) {
  const paid = new Date(paidAt);
  const target = new Date(Date.UTC(paid.getUTCFullYear(), paid.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(paid.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Ouvre l’abonnement après un premier paiement réussi. Mollie rappelle le webhook à chaque nouvel essai :
 * l’abonnement déjà créé pour ce paiement est retrouvé par ses métadonnées au lieu d’être recréé.
 */
async function ensureSubscription(mollie: Mollie, payment: PaymentResponse, dossierId: string, plan: Plan): Promise<SubscriptionResponse> {
  const customerId = payment.customerId!;
  const pages = await mollie.subscriptions.list({ customerId, limit: 50 });
  for await (const page of pages) {
    const existing = page.result.embedded.subscriptions?.find((item) => metadataString(item.metadata, "first_payment_id") === payment.id);
    if (existing) return mollie.subscriptions.get({ customerId, subscriptionId: existing.id });
  }
  return mollie.subscriptions.create({
    customerId,
    subscriptionRequest: {
      amount: money(plan.cents), interval: planInterval(plan), startDate: renewalDate(payment.paidAt ?? new Date().toISOString(), plan.months),
      // La description doit être unique parmi les abonnements du client : le paiement initial la distingue.
      description: `${brand.name} · abonnement ${plan.label} · ${payment.id}`,
      mandateId: payment.mandateId ?? undefined, webhookUrl: webhookUrl(),
      metadata: { dossier_id: dossierId, formule: plan.id, first_payment_id: payment.id },
    },
  });
}

/** Relit le paiement chez Mollie (la notification ne porte que son identifiant) et l’applique au dossier. */
export async function applyMolliePayment(paymentId: string): Promise<MollieResult> {
  const mollie = getMollie();
  let payment: PaymentResponse;
  try { payment = await mollie.payments.get({ paymentId }); }
  catch (error) {
    // Identifiant inconnu de ce compte (autre mode, autre site) : rien à faire, et rien à relancer.
    if (error instanceof ClientError && error.statusCode === 404) return { ignored: true };
    throw error;
  }
  // Seul un paiement encaissé compte ; un remboursement ou une contestation garde le statut « paid ».
  if (!payment.paidAt || payment.amount.currency !== "EUR" || !payment.customerId) return { ignored: true };

  let subscription: SubscriptionResponse | null = null;
  let dossier: { id: string; current_period_end: string | null } | null = null;
  if (payment.subscriptionId) {
    subscription = await mollie.subscriptions.get({ customerId: payment.customerId, subscriptionId: payment.subscriptionId });
    const fromMetadata = uuid(metadataString(subscription.metadata, "dossier_id"));
    dossier = fromMetadata ? await dossierBy("id", fromMetadata) : await dossierBy("membership_id", membershipId(payment.customerId, subscription.id));
  } else {
    const fromMetadata = uuid(metadataString(payment.metadata, "dossier_id"));
    if (fromMetadata) dossier = await dossierBy("id", fromMetadata);
  }
  if (!dossier) return { ignored: true };
  const plan = findPlan(metadataString(subscription?.metadata ?? payment.metadata, "formule")) ?? planFromAmount(cents(payment.amount));
  if (!plan) return { ignored: true };

  const total = cents(payment.amount);
  const refunded = Math.min(total, cents(payment.amountRefunded) + cents(payment.amountChargedBack));
  // Si l’ouverture de l’abonnement échoue, le paiement est tout de même enregistré et le dossier publié ;
  // l’erreur est renvoyée ensuite pour que Mollie rappelle le webhook et que l’abonnement soit retenté.
  let failure: unknown = null;
  if (payment.sequenceType === "first" && refunded < total) {
    subscription = await ensureSubscription(mollie, payment, dossier.id, plan).catch((error) => { failure = error; return null; });
  }
  const membership = subscription ? subscriptionSnapshot(subscription, dossier.current_period_end) : null;
  const email = payment.sequenceType === "first"
    ? await mollie.customers.get({ customerId: payment.customerId }).then((customer) => customer.email ?? null, () => null)
    : null;

  const admin = createAdminClient();
  // Mollie ne numérote pas ses notifications : l’état relu sert d’identifiant, un même état n’est appliqué qu’une fois.
  const eventId = `mollie:${payment.id}:${payment.status}:${refunded}`;
  const { data, error } = await admin.rpc("apply_payment_event", {
    p_event_id: eventId, p_event_type: refunded > 0 ? "payment.refunded" : "payment.paid", p_object_id: payment.id,
    p_created_at: payment.paidAt, p_dossier_id: dossier.id,
    p_payment: {
      id: payment.id, local_id: uuid(metadataString(payment.metadata, "payment_id")), formule: plan.id, paid_at: payment.paidAt,
      total_cents: total, refunded_cents: refunded, email,
    },
    p_membership: membership,
  });
  databaseError(error);
  const applied = data as Applied;
  // Une notification déjà appliquée peut encore apporter l’abonnement qui manquait.
  if (applied.duplicate && membership) {
    const synced = await admin.rpc("sync_membership", { p_dossier_id: dossier.id, p_membership: membership });
    databaseError(synced.error);
  }
  return { ...applied, ignored: false, dossierId: dossier.id, failure };
}

/** Arrête les renouvellements. Mollie applique l’arrêt immédiatement ; la période payée reste accessible. */
export async function cancelSubscription(customerId: string, subscriptionId: string) {
  const mollie = getMollie();
  try { return await mollie.subscriptions.cancel({ customerId, subscriptionId }); }
  catch (error) {
    // Déjà arrêté chez Mollie : l’état actuel suffit.
    if (error instanceof ClientError && (error.statusCode === 404 || error.statusCode === 422)) return mollie.subscriptions.get({ customerId, subscriptionId });
    throw error;
  }
}
