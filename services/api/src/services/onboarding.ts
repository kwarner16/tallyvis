import type { Business } from "@tallyvis/types";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { getBusinessById, confirmOnboardingStage, type OnboardingStage } from "../repositories/businesses";
import { sendEstimatorPublishedEmail } from "./lifecycleEmails";

export type { OnboardingStage };

/**
 * TallyVis V2 Phase 4 (2026-12) — self-service onboarding progress,
 * read directly off `businesses.onboarding_*_confirmed_at` (see
 * migration 0029's own comment for why these are real, owner-stamped
 * timestamps and not inferred from unrelated data). One function, one
 * source of truth, used by both the setup wizard itself and the
 * dashboard's "finish setup" checklist — never two separate
 * "is this done" computations that could drift apart.
 */
export interface OnboardingStatus {
  businessInfoConfirmed: boolean;
  industrySelected: boolean;
  pricingConfirmed: boolean;
  estimatorConfirmed: boolean;
  published: boolean;
  /** True only when every stage above is true. */
  isComplete: boolean;
  /** The first incomplete stage, in the brief's own fixed order — what the wizard should default to showing, and what the dashboard checklist should link to. `undefined` when `isComplete`. */
  nextStage?: OnboardingStage;
}

const STAGE_ORDER: OnboardingStage[] = ["businessInfo", "industry", "pricing", "estimator", "published"];

export function deriveOnboardingStatus(business: Business): OnboardingStatus {
  const completed: Record<OnboardingStage, boolean> = {
    businessInfo: Boolean(business.onboardingBusinessInfoConfirmedAt),
    industry: Boolean(business.onboardingIndustrySelectedAt),
    pricing: Boolean(business.onboardingPricingConfirmedAt),
    estimator: Boolean(business.onboardingEstimatorConfirmedAt),
    published: Boolean(business.onboardingPublishedAt),
  };
  const nextStage = STAGE_ORDER.find((stage) => !completed[stage]);
  return {
    businessInfoConfirmed: completed.businessInfo,
    industrySelected: completed.industry,
    pricingConfirmed: completed.pricing,
    estimatorConfirmed: completed.estimator,
    published: completed.published,
    isComplete: nextStage === undefined,
    nextStage,
  };
}

export async function getOnboardingStatus(db: Queryable, session: AuthSession): Promise<OnboardingStatus> {
  const business = await getBusinessById(db, session.businessId);
  if (!business) throw new Error("Business not found.");
  return deriveOnboardingStatus(business);
}

/**
 * The one write path for every stage — a thin, named wrapper over the
 * repository so every caller goes through the same tenant-scoped
 * (`session.businessId`, never a bare id) entry point the rest of this
 * package already requires.
 *
 * `confirmOnboardingStage` itself is idempotent (COALESCE — see its own
 * comment), so re-confirming an already-confirmed "published" stage is
 * always a safe no-op; this checks whether it was ALREADY set BEFORE
 * this call specifically so the "estimator published" email only ever
 * fires once, at the real first-publish moment, never on a later
 * revisit.
 */
export async function confirmOnboardingStageForSession(
  db: Queryable,
  session: AuthSession,
  stage: OnboardingStage,
): Promise<OnboardingStatus> {
  const before = await getBusinessById(db, session.businessId);
  const wasAlreadyPublished = Boolean(before?.onboardingPublishedAt);

  const business = await confirmOnboardingStage(db, session.businessId, stage);

  if (stage === "published" && !wasAlreadyPublished) {
    try {
      sendEstimatorPublishedEmail(db, business);
    } catch (err) {
      console.error("confirmOnboardingStageForSession: sendEstimatorPublishedEmail failed synchronously:", err);
    }
  }

  return deriveOnboardingStatus(business);
}
