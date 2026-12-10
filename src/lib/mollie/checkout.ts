import "server-only";
import type { Answers } from "@/types/domain";
import { brand } from "@/config/brand";
import { findPlan, type PlanId } from "@/config/pricing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAccessToken } from "@/lib/security/access-token";
import { ApiError, appUrl } from "@/lib/security/config";
import { databaseError } from "@/lib/security/http";
import { getMollie, money, webhookUrl } from "./client";

type Account = { id: string; email?: string | null };
type Target = { answers: Answers; user: Account } | { dossierId: string; token: string; user: Account };

/** Le client Mollie du compte, créé au premier paiement puis réutilisé (réactivation, autre dossier). */
async function customerFor(mollie: ReturnType<typeof getMollie>, user: Account): Promise<string> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("profiles").select("mollie_customer_id").eq("id", user.id).maybeSingle();
  databaseError(error);
  const known = data?.mollie_customer_id as string | null | undefined;
  if (known) {
    // Un client créé avec la clé de test n’existe pas en mode live, et inversement.
    const found = await mollie.customers.get({ customerId: known }).then(() => true, () => false);
    if (found) return known;
  }
  const customer = await mollie.customers.create({ entityCustomer: { email: user.email ?? null, metadata: { user_id: user.id } } });
  const saved = await admin.from("profiles").update({ mollie_customer_id: customer.id }).eq("id", user.id);
  databaseError(saved.error);
  return customer.id;
}

/** Crée le dossier du compte au passage en caisse, ou rouvre celui dont l’abonnement est terminé. */
export async function createCheckout(formule: PlanId, target: Target): Promise<string> {
  const plan = findPlan(formule);
  if (!plan) throw new ApiError("Cette formule n’existe pas.", 400, "INVALID_INPUT");
  const mollie = getMollie(); const notify = webhookUrl(); const origin = appUrl();
  const admin = createAdminClient();
  const token = "answers" in target ? createAccessToken() : target.token;
  const started = "answers" in target
    ? await admin.rpc("start_checkout", { p_answers: target.answers, p_access_token: token, p_formule: plan.id, p_montant: plan.cents, p_user_id: target.user.id })
    : await admin.rpc("reopen_checkout", { p_dossier_id: target.dossierId, p_formule: plan.id, p_montant: plan.cents, p_user_id: target.user.id });
  databaseError(started.error);
  const { dossier_id: dossierId, payment_id: paymentId } = started.data as { dossier_id: string; payment_id: string };
  const customerId = await customerFor(mollie, target.user);
  // Premier paiement d’un abonnement : il crée le mandat qui servira aux renouvellements.
  // Le lien d’accès n’y figure jamais. La date de renonciation à la rétractation, cochée juste avant, reste attachée au paiement.
  const payment = await mollie.payments.create({
    paymentRequest: {
      description: `${brand.name} · formule ${plan.label}`,
      amount: money(plan.cents),
      sequenceType: "first",
      customerId,
      redirectUrl: `${origin}/dossier/${token}`,
      webhookUrl: notify,
      locale: "fr_FR",
      metadata: { dossier_id: dossierId, payment_id: paymentId, formule: plan.id, renonciation_retractation: new Date().toISOString() },
    },
  });
  const attached = await admin.from("payments").update({ checkout_id: payment.id }).eq("id", paymentId).eq("statut", "en_attente");
  databaseError(attached.error);
  const url = payment.links.checkout?.href;
  if (!url) throw new ApiError("Le paiement n’a pas pu s’ouvrir. Réessayez dans un instant.", 502, "CHECKOUT_UNAVAILABLE");
  return url;
}
