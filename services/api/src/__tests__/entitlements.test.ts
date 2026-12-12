import { describe, expect, it } from "vitest";
import {
  resolveEntitlementState,
  hasAccessForState,
  resolveAiAllowance,
  hasBrandingRemovalEntitlement,
  type EntitlementContext,
} from "../services/entitlements";
import type { Subscription } from "../repositories/subscriptions";

/**
 * TallyVis V2 Phase 3 (2026-12) — pure unit coverage of
 * `services/entitlements.ts`'s state machine. Deliberately DB-free (no
 * `useTestDb()`/`testHarness` import): every function exercised here
 * (`resolveEntitlementState`, `hasAccessForState`, `resolveAiAllowance`,
 * `hasBrandingRemovalEntitlement`) is pure, taking already-loaded
 * business/subscription data rather than touching Postgres itself, so
 * this file is one of the few in this package that actually runs in an
 * environment with no database configured — see the implementation
 * report's verification section for why most of this package's test
 * suite could not be executed this pass.
 */

const NOW = Date.parse("2026-12-11T00:00:00.000Z");

function ctx(overrides: Partial<EntitlementContext> = {}): EntitlementContext {
  return {
    business: { id: "biz_1", legacyAccessGrandfathered: false },
    subscription: undefined,
    isComplimentary: false,
    ...overrides,
  };
}

function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub_1",
    businessId: "biz_1",
    planId: "growth",
    status: "trialing",
    cancelAtPeriodEnd: false,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("resolveEntitlementState", () => {
  it("is complimentary when the business has Founding Creator complimentary access, regardless of subscription state", () => {
    const state = resolveEntitlementState(ctx({ isComplimentary: true, subscription: sub({ status: "canceled" }) }), NOW);
    expect(state).toBe("complimentary");
  });

  it("is grandfathered for a legacy business, regardless of having no subscription row at all", () => {
    const state = resolveEntitlementState(
      ctx({ business: { id: "biz_1", legacyAccessGrandfathered: true }, subscription: undefined }),
      NOW,
    );
    expect(state).toBe("grandfathered");
  });

  it("is no_record for a business with no subscription row and no grandfathering — the Phase 3 loophole fix (was unrestricted access pre-Phase-3)", () => {
    expect(resolveEntitlementState(ctx({ subscription: undefined }), NOW)).toBe("no_record");
  });

  it("TallyVis V2 Phase 4: grandfathering never overrides a REAL subscription's own status — a canceled or past-due subscription wins even for a grandfathered business", () => {
    const grandfatheredBusiness = { id: "biz_1", legacyAccessGrandfathered: true };
    expect(resolveEntitlementState(ctx({ business: grandfatheredBusiness, subscription: sub({ status: "canceled" }) }), NOW)).toBe(
      "canceled",
    );
    expect(
      resolveEntitlementState(ctx({ business: grandfatheredBusiness, subscription: sub({ status: "incomplete" }) }), NOW),
    ).toBe("incomplete");
    // Still fully grants access for the one case grandfathering actually exists for: no subscription row at all.
    expect(resolveEntitlementState(ctx({ business: grandfatheredBusiness, subscription: undefined }), NOW)).toBe(
      "grandfathered",
    );
  });

  it("is trialing while trialEndsAt is still in the future", () => {
    const state = resolveEntitlementState(
      ctx({ subscription: sub({ status: "trialing", trialEndsAt: new Date(NOW + 86_400_000).toISOString() }) }),
      NOW,
    );
    expect(state).toBe("trialing");
  });

  it("is trial_expired once trialEndsAt has passed, even though the stored status is still literally trialing", () => {
    const state = resolveEntitlementState(
      ctx({ subscription: sub({ status: "trialing", trialEndsAt: new Date(NOW - 86_400_000).toISOString() }) }),
      NOW,
    );
    expect(state).toBe("trial_expired");
  });

  it("is past_due_active for an active subscription Stripe itself reports as past_due", () => {
    const state = resolveEntitlementState(ctx({ subscription: sub({ status: "active", providerStatus: "past_due" }) }), NOW);
    expect(state).toBe("past_due_active");
  });

  it("is active for a clean active subscription", () => {
    expect(resolveEntitlementState(ctx({ subscription: sub({ status: "active" }) }), NOW)).toBe("active");
  });

  it("is canceled for both a canceled and an expired stored status", () => {
    expect(resolveEntitlementState(ctx({ subscription: sub({ status: "canceled" }) }), NOW)).toBe("canceled");
    expect(resolveEntitlementState(ctx({ subscription: sub({ status: "expired" }) }), NOW)).toBe("canceled");
  });

  it("is incomplete for an incomplete checkout", () => {
    expect(resolveEntitlementState(ctx({ subscription: sub({ status: "incomplete" }) }), NOW)).toBe("incomplete");
  });
});

describe("hasAccessForState", () => {
  it("grants access for complimentary, grandfathered, trialing, past_due_active, and active", () => {
    for (const state of ["complimentary", "grandfathered", "trialing", "past_due_active", "active"] as const) {
      expect(hasAccessForState(state)).toBe(true);
    }
  });

  it("denies access for no_record, trial_expired, canceled, and incomplete", () => {
    for (const state of ["no_record", "trial_expired", "canceled", "incomplete"] as const) {
      expect(hasAccessForState(state)).toBe(false);
    }
  });
});

describe("resolveAiAllowance", () => {
  it("caps a trialing business at TRIAL_MAX_AI_ESTIMATES for the whole trial, under the single \"trial\" scope — never a monthly-resetting one", () => {
    const { limit, scope } = resolveAiAllowance("trialing", "growth", new Date(NOW));
    expect(limit).toBe(50);
    expect(scope).toBe("trial");
  });

  it("uses the subscribed plan's own monthly allowance for an active subscription, scoped to the current UTC month", () => {
    const { limit, scope } = resolveAiAllowance("active", "starter", new Date(NOW));
    expect(limit).toBe(50);
    expect(scope).toBe("2026-12");

    const growth = resolveAiAllowance("active", "growth", new Date(NOW));
    expect(growth.limit).toBe(150);
    const pro = resolveAiAllowance("active", "pro", new Date(NOW));
    expect(pro.limit).toBe(300);
  });

  it("grants the Pro-level safety-net allowance for complimentary/grandfathered access, never unlimited", () => {
    expect(resolveAiAllowance("complimentary", undefined, new Date(NOW)).limit).toBe(300);
    expect(resolveAiAllowance("grandfathered", undefined, new Date(NOW)).limit).toBe(300);
  });

  it("TallyVis V2 Phase 4: aligns an active subscription's scope to its OWN billing cycle (currentPeriodStart), not the UTC calendar month, when known", () => {
    const periodStart = "2026-12-05T00:00:00.000Z"; // this business is billed on the 5th, not the 1st
    const { scope } = resolveAiAllowance("active", "growth", new Date(NOW), periodStart);
    expect(scope).not.toBe("2026-12");
    expect(scope).toBe(`${periodStart}:m0`); // NOW (2026-12-11) is still within the same ~30-day window as Dec 5
  });

  it("TallyVis V2 Phase 4: an ANNUAL subscription still gets a fresh scope every ~30 days, not one single scope for the whole year", () => {
    const annualPeriodStart = "2026-01-01T00:00:00.000Z"; // a full year's worth of currentPeriodStart/_end
    const threeMonthsLater = new Date(Date.parse(annualPeriodStart) + 95 * 24 * 60 * 60 * 1000);
    const { scope: monthZero } = resolveAiAllowance("active", "growth", new Date(annualPeriodStart), annualPeriodStart);
    const { scope: monthThree } = resolveAiAllowance("active", "growth", threeMonthsLater, annualPeriodStart);
    expect(monthZero).toBe(`${annualPeriodStart}:m0`);
    expect(monthThree).toBe(`${annualPeriodStart}:m3`);
    expect(monthZero).not.toBe(monthThree);
  });

  it("falls back to the UTC calendar month when currentPeriodStart isn't known yet (no webhook has landed)", () => {
    const { scope } = resolveAiAllowance("active", "growth", new Date(NOW), undefined);
    expect(scope).toBe("2026-12");
  });

  it("grants zero allowance for every access-denying state", () => {
    for (const state of ["no_record", "trial_expired", "canceled", "incomplete"] as const) {
      expect(resolveAiAllowance(state, "growth", new Date(NOW)).limit).toBe(0);
    }
  });
});

describe("hasBrandingRemovalEntitlement", () => {
  it("removes branding for a trialing business — the brief's own \"trial = Growth feature access\", regardless of the trial's nominal planId", () => {
    expect(hasBrandingRemovalEntitlement("trialing", "starter")).toBe(true);
    expect(hasBrandingRemovalEntitlement("trialing", undefined)).toBe(true);
  });

  it("follows the real subscribed plan once active: false for Starter, true for Growth and Pro", () => {
    expect(hasBrandingRemovalEntitlement("active", "starter")).toBe(false);
    expect(hasBrandingRemovalEntitlement("active", "growth")).toBe(true);
    expect(hasBrandingRemovalEntitlement("active", "pro")).toBe(true);
  });

  it("removes branding for complimentary/grandfathered access (Pro-level safety net)", () => {
    expect(hasBrandingRemovalEntitlement("complimentary", undefined)).toBe(true);
    expect(hasBrandingRemovalEntitlement("grandfathered", undefined)).toBe(true);
  });

  it("never removes branding for any access-denying state, even if the stale planId would otherwise qualify", () => {
    for (const state of ["no_record", "trial_expired", "canceled", "incomplete"] as const) {
      expect(hasBrandingRemovalEntitlement(state, "growth")).toBe(false);
    }
  });
});
