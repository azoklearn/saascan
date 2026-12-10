import { z } from "zod";
import { parseMembershipId, subscriptionSnapshot } from "@/lib/mollie/client";
import { cancelSubscription } from "@/lib/mollie/webhook";
import { parseAccessToken } from "@/lib/security/access-token";
import { ApiError } from "@/lib/security/config";
import { databaseError, errorResponse, json, readJson } from "@/lib/security/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { findDossier, hasAccess } from "@/lib/supabase/dossiers";
export const runtime = "nodejs";

/** Résiliation : plus aucun prélèvement, et le dossier reste accessible jusqu’à la fin de la période déjà payée. */
export async function POST(request: Request) {
  try {
    const body = z.object({ token: z.string() }).strict().parse(await readJson(request));
    const admin = createAdminClient();
    const dossier = await findDossier(admin, parseAccessToken(body.token));
    const membership = dossier.membership_id ? parseMembershipId(dossier.membership_id) : null;
    if (!membership || !hasAccess(dossier)) throw new ApiError("Aucun abonnement actif pour ce dossier.", 409, "INVALID_STATE");
    if (!dossier.cancel_at_period_end) {
      const subscription = await cancelSubscription(membership.customerId, membership.subscriptionId);
      const { error } = await admin.rpc("sync_membership", { p_dossier_id: dossier.id, p_membership: subscriptionSnapshot(subscription, dossier.current_period_end) });
      databaseError(error);
    }
    return json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
