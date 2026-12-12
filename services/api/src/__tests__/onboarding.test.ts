import { describe, expect, it } from "vitest";
import { deriveOnboardingStatus } from "../services/onboarding";
import type { Business } from "@tallyvis/types";

/**
 * TallyVis V2 Phase 4 (2026-12) — pure, DB-free unit coverage of
 * `deriveOnboardingStatus`, the single source of truth both the setup
 * wizard and the dashboard checklist read.
 */

function business(overrides: Partial<Business> = {}): Business {
  return {
    id: "biz_1",
    name: "Sparkle Windows",
    email: "owner@sparkle.example",
    phone: "",
    serviceArea: "",
    defaultIndustry: "window-cleaning",
    createdAt: "2026-12-01T00:00:00.000Z",
    publicEmbedId: "embed_1",
    needsOnboarding: false,
    smsNotificationsEnabled: false,
    legacyAccessGrandfathered: false,
    ...overrides,
  };
}

describe("deriveOnboardingStatus", () => {
  it("is entirely incomplete for a brand-new business, with businessInfo as the next stage", () => {
    const status = deriveOnboardingStatus(business());
    expect(status.isComplete).toBe(false);
    expect(status.nextStage).toBe("businessInfo");
    expect(status.businessInfoConfirmed).toBe(false);
    expect(status.industrySelected).toBe(false);
    expect(status.pricingConfirmed).toBe(false);
    expect(status.estimatorConfirmed).toBe(false);
    expect(status.published).toBe(false);
  });

  it("advances nextStage in the brief's own fixed order as each stage is confirmed", () => {
    const now = "2026-12-05T00:00:00.000Z";
    expect(deriveOnboardingStatus(business({ onboardingBusinessInfoConfirmedAt: now })).nextStage).toBe("industry");
    expect(
      deriveOnboardingStatus(
        business({ onboardingBusinessInfoConfirmedAt: now, onboardingIndustrySelectedAt: now }),
      ).nextStage,
    ).toBe("pricing");
    expect(
      deriveOnboardingStatus(
        business({
          onboardingBusinessInfoConfirmedAt: now,
          onboardingIndustrySelectedAt: now,
          onboardingPricingConfirmedAt: now,
        }),
      ).nextStage,
    ).toBe("estimator");
    expect(
      deriveOnboardingStatus(
        business({
          onboardingBusinessInfoConfirmedAt: now,
          onboardingIndustrySelectedAt: now,
          onboardingPricingConfirmedAt: now,
          onboardingEstimatorConfirmedAt: now,
        }),
      ).nextStage,
    ).toBe("published");
  });

  it("is complete, with no nextStage, only once every stage is confirmed", () => {
    const now = "2026-12-05T00:00:00.000Z";
    const status = deriveOnboardingStatus(
      business({
        onboardingBusinessInfoConfirmedAt: now,
        onboardingIndustrySelectedAt: now,
        onboardingPricingConfirmedAt: now,
        onboardingEstimatorConfirmedAt: now,
        onboardingPublishedAt: now,
      }),
    );
    expect(status.isComplete).toBe(true);
    expect(status.nextStage).toBeUndefined();
    expect(status.published).toBe(true);
  });

  it("never treats a later-confirmed stage as skipping an earlier, unconfirmed one for nextStage purposes", () => {
    // Pathological/hand-edited data: pricing confirmed but business info
    // isn't. nextStage must still point at the earliest gap, never a
    // later one, so the wizard/checklist always sends the owner to the
    // right place first.
    const status = deriveOnboardingStatus(business({ onboardingPricingConfirmedAt: "2026-12-05T00:00:00.000Z" }));
    expect(status.nextStage).toBe("businessInfo");
    expect(status.isComplete).toBe(false);
  });
});
