"use server";

import { revalidatePath } from "next/cache";
import {
  AiProviderError,
  confirmOnboardingStageForSession,
  getOnboardingStatus,
  runTestEstimate,
  updateCurrentBusiness,
  type OnboardingStage,
  type OnboardingStatus,
  type UpdateBusinessInput,
  type TestEstimateInput,
  type TestEstimateResult,
} from "@tallyvis/api";
import { requireContext } from "./session";
import { describeAiErrorCategory } from "./aiErrorMessages";
import type { ActionResult } from "./actionResult";

/**
 * TallyVis V2 Phase 4 (2026-12) — the self-service setup wizard's Server
 * Actions. Every write goes through `requireContext()` the same way
 * every other mutation in this app does — a client never supplies its
 * own businessId, and every stage confirmation is re-derived from the
 * session, never trusted from whatever step the client thinks it's on.
 */

export async function getOnboardingStatusAction(): Promise<ActionResult<OnboardingStatus>> {
  const { db, session } = await requireContext();
  try {
    return { ok: true, data: await getOnboardingStatus(db, session) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not load setup status." };
  }
}

async function confirmStage(stage: OnboardingStage): Promise<ActionResult<OnboardingStatus>> {
  const { db, session } = await requireContext();
  try {
    const status = await confirmOnboardingStageForSession(db, session, stage);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/setup");
    return { ok: true, data: status };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not save this step." };
  }
}

/** Step 1: saves business info (reusing the same validated save path Settings uses) and confirms the stage in one call. */
export async function confirmBusinessInfoAction(input: UpdateBusinessInput): Promise<ActionResult<OnboardingStatus>> {
  const { db, session } = await requireContext();
  try {
    await updateCurrentBusiness(db, session, input);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not save your business information." };
  }
  return confirmStage("businessInfo");
}

/** Step 2: industry selection — trivial today (window cleaning is the only active industry), but the real server-side confirmation step the brief asks for regardless, ready for a real choice once more industries are implemented. */
export async function confirmIndustryAction(): Promise<ActionResult<OnboardingStatus>> {
  return confirmStage("industry");
}

/** Step 3: pricing — confirmed AFTER the business has reviewed/edited their rules via the existing `PricingPageClient`. */
export async function confirmPricingAction(): Promise<ActionResult<OnboardingStatus>> {
  return confirmStage("pricing");
}

/** Step 4: estimator branding/customization — confirmed after reviewing the live preview. */
export async function confirmEstimatorAction(): Promise<ActionResult<OnboardingStatus>> {
  return confirmStage("estimator");
}

/** Step 5: publish — the final "Finish setup" action. */
export async function confirmPublishedAction(): Promise<ActionResult<OnboardingStatus>> {
  return confirmStage("published");
}

/**
 * "Run a test estimate" — a REAL AI analysis + REAL pricing calculation
 * against this business's own configuration, consuming a real AI usage
 * unit (see `runTestEstimate`'s own comment), but never creating a
 * customer/quote row. Errors are returned as-is when they're already a
 * safe, categorized `AiProviderError` message (see `aiErrorMessages.ts`);
 * only used here to decide the generic fallback.
 */
export async function runTestEstimateAction(input: TestEstimateInput): Promise<ActionResult<TestEstimateResult>> {
  const { db, session } = await requireContext();
  try {
    const result = await runTestEstimate(db, session, input);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/setup");
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof AiProviderError) return { ok: false, message: describeAiErrorCategory(err.category) };
    return { ok: false, message: "Could not run a test estimate." };
  }
}
