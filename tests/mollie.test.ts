import { describe, expect, it, vi } from "vitest";
import type { SubscriptionResponse } from "mollie-api-typescript/models";

vi.mock("server-only", () => ({}));
const { membershipId, money, cents, parseMembershipId, planInterval, subscriptionSnapshot } = await import("@/lib/mollie/client");
const { renewalDate } = await import("@/lib/mollie/webhook");
const { plans } = await import("@/config/pricing");

const subscription = (status: SubscriptionResponse["status"], nextPaymentDate?: string) => ({
  id: "sub_abc", customerId: "cst_xyz", status, nextPaymentDate, metadata: { formule: "trimestriel" },
}) as unknown as SubscriptionResponse;

describe("Paiements Mollie", () => {
  it("convertit les montants et les intervalles des formules", () => {
    expect(money(1899)).toEqual({ currency: "EUR", value: "18.99" });
    expect(cents({ value: "69.99" })).toBe(6999);
    expect(plans.map(planInterval)).toEqual(["1 month", "3 months", "12 months"]);
  });

  it("enregistre le client avec l’abonnement et refuse tout autre format", () => {
    expect(parseMembershipId(membershipId("cst_xyz", "sub_abc"))).toEqual({ customerId: "cst_xyz", subscriptionId: "sub_abc" });
    expect(parseMembershipId("mem_whop_ancien")).toBeNull();
  });

  it("place le premier renouvellement une période après le paiement, au dernier jour du mois si besoin", () => {
    expect(renewalDate("2026-12-10T16:00:00Z", 1)).toBe("2027-01-10");
    expect(renewalDate("2027-01-31T10:00:00Z", 1)).toBe("2027-02-28");
    expect(renewalDate("2026-11-30T10:00:00Z", 3)).toBe("2027-02-28");
    expect(renewalDate("2026-02-28T10:00:00Z", 12)).toBe("2027-02-28");
  });

  it("garde l’accès jusqu’à la fin de la période payée après l’arrêt de l’abonnement", () => {
    const active = subscriptionSnapshot(subscription("active", "2027-03-10"), null);
    expect(active).toMatchObject({ id: "cst_xyz/sub_abc", status: "active", cancel_at_period_end: false, current_period_end: "2027-03-10T23:59:59Z", formule: "trimestriel" });
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString();
    expect(subscriptionSnapshot(subscription("canceled"), future)).toMatchObject({ status: "canceling", cancel_at_period_end: true, current_period_end: future });
    expect(subscriptionSnapshot(subscription("suspended"), "2020-01-01T00:00:00Z")).toMatchObject({ status: "canceled" });
    expect(subscriptionSnapshot(subscription("pending", "2027-03-10"), null).status).toBe("active");
  });

});
