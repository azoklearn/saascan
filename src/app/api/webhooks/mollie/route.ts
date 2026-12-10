import { after } from "next/server";
import { publishDossier, publishExtras } from "@/lib/dossier/publish";
import { parseMembershipId } from "@/lib/mollie/client";
import { applyMolliePayment, cancelSubscription } from "@/lib/mollie/webhook";
import { ApiError } from "@/lib/security/config";
import { errorResponse, json } from "@/lib/security/http";
export const runtime = "nodejs";
export const maxDuration = 60;

const logFailure = (label: string, id: string) => (error: unknown) => console.error(`[SaaScan] ${label}`, id, error instanceof Error ? error.message : "");

/**
 * Mollie envoie seulement « id=tr_… », sans signature : le paiement est toujours relu chez Mollie avec la clé API,
 * jamais cru sur parole. Toute réponse autre que 200 fait rappeler Mollie plus tard, ce qui sert de reprise.
 */
export async function POST(request: Request) {
  try {
    const form = new URLSearchParams(await request.text());
    const paymentId = form.get("id") ?? "";
    if (!/^tr_\w{4,64}$/.test(paymentId)) throw new ApiError("Notification Mollie invalide.", 400);
    const result = await applyMolliePayment(paymentId);
    if (!result.ignored && !result.duplicate && (result.first_payment || result.refund_confirmed)) {
      after(async () => {
        // La page du dossier relance la publication si ce travail échoue.
        if (result.first_payment) {
          await publishDossier(result.dossierId).then(() => publishExtras(result.dossierId))
            .catch(logFailure("Publication du dossier à reprendre", result.dossierId));
        }
        const membership = result.refund_confirmed && result.membership_id ? parseMembershipId(result.membership_id) : null;
        if (membership) {
          await cancelSubscription(membership.customerId, membership.subscriptionId)
            .catch(logFailure("Abonnement remboursé à arrêter", result.dossierId));
        }
      });
    }
    if (!result.ignored && result.failure) {
      logFailure("Abonnement Mollie à ouvrir", result.dossierId)(result.failure);
      return json({ error: "Abonnement à retenter." }, 503);
    }
    return json({ received: true });
  } catch (error) { return errorResponse(error); }
}
