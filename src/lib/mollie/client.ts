import "server-only";
import { Client } from "mollie-api-typescript";
import type { Amount, SubscriptionResponse } from "mollie-api-typescript/models";
import { findPlan, plans, type Plan } from "@/config/pricing";
import { ApiError, appUrl, requireEnv } from "@/lib/security/config";

/** Clé `test_…` pour le mode test, `live_…` pour de vraies ventes. Elle reste côté serveur. */
export function getMollie() {
  const apiKey = requireEnv("MOLLIE_API_KEY");
  if (!/^(test|live)_\w+$/.test(apiKey)) throw new ApiError("MOLLIE_API_KEY doit commencer par test_ ou live_.", 503, "NOT_CONFIGURED");
  return new Client({ security: { apiKey }, timeoutMs: 20_000 });
}

/** Mollie appelle cette adresse à chaque changement d’état d’un paiement, renouvellements compris. */
export function webhookUrl() {
  const origin = appUrl();
  if (!origin.startsWith("https://")) {
    throw new ApiError("Mollie exige une adresse HTTPS publique pour ses notifications : testez le paiement sur l’adresse Railway du site.", 503, "NOT_CONFIGURED");
  }
  return `${origin}/api/webhooks/mollie`;
}

export const money = (cents: number): Amount => ({ currency: "EUR", value: (cents / 100).toFixed(2) });
export const cents = (amount: { value: string } | null | undefined) => amount ? Math.round(Number(amount.value) * 100) : 0;
/** Intervalle de renouvellement Mollie : « 1 month », « 3 months » ou « 12 months ». */
export const planInterval = (plan: Plan) => `${plan.months} ${plan.months === 1 ? "month" : "months"}`;
export const planFromAmount = (value: number) => plans.find((plan) => plan.cents === value);

export const metadataString = (metadata: unknown, key: string) => {
  const value = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" ? value : null;
};

/** L’abonnement Mollie appartient à un client : l’identifiant enregistré porte les deux. */
export const membershipId = (customerId: string, subscriptionId: string) => `${customerId}/${subscriptionId}`;
export function parseMembershipId(value: string) {
  const match = /^(cst_\w+)\/(sub_\w+)$/.exec(value);
  return match ? { customerId: match[1], subscriptionId: match[2] } : null;
}

/**
 * L’état de l’abonnement tel que Mollie le décrit au moment de la lecture, traduit dans les états du dossier.
 * Mollie arrête un abonnement immédiatement : la période déjà payée (connue avant l’arrêt) reste accessible,
 * sous l’état « canceling », jusqu’à sa fin.
 */
export function subscriptionSnapshot(subscription: SubscriptionResponse, knownPeriodEnd: string | null) {
  const running = subscription.status === "active" || subscription.status === "pending";
  const periodEnd = running && subscription.nextPaymentDate ? `${subscription.nextPaymentDate}T23:59:59Z` : knownPeriodEnd;
  const status = running ? "active" : periodEnd && Date.parse(periodEnd) > Date.now() ? "canceling" : "canceled";
  return {
    id: membershipId(subscription.customerId, subscription.id), status, cancel_at_period_end: !running,
    current_period_end: periodEnd, formule: findPlan(metadataString(subscription.metadata, "formule"))?.id ?? null,
    synced_at: new Date().toISOString(),
  };
}
