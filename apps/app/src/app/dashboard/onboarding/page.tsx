import { cookies } from "next/headers";
import { isPlanId, isBillingInterval, getTrialDaysForNewSubscription } from "@tallyvis/config";
import { billingConfigured, getSubscription, getEntitlementStateForSession } from "@tallyvis/api";
import { requireContext } from "@/lib/session";
import { INTENDED_PLAN_COOKIE_NAME, INTENDED_INTERVAL_COOKIE_NAME } from "@/lib/constants";
import { PlanSelector } from "@/components/dashboard/PlanSelector";

/**
 * Phase 14 plan selection (see docs/decisions/0016-onboarding-billing-embed.md),
 * reframed for TallyVis V2 Phase 3 (2026-12): every new business now
 * already has a real, no-card, 30-day trial automatically granted at
 * signup (`services/auth.ts`'s `signUp`/`services/googleAuth.ts`'s Google
 * signup path — see `startTrialForNewBusiness`), so this page is no
 * longer "choose a plan to start your trial" — it's "you're already
 * trialing; pick a plan whenever you're ready to add billing." Per the
 * brief's own instruction, this phase does NOT rebuild the onboarding
 * flow/navigation itself (a business still lands here right after
 * signup) — only this page's copy and the entitlement state it reads,
 * which were actively WRONG under the old framing: `isTrialEligible`
 * would already read `false` for every brand-new business (the auto-trial
 * stamps `trialUsedAt` at signup), so the old copy would have told every
 * new customer "you've already used your free trial" the moment they
 * finished signing up.
 *
 * Hardening note (post-launch audit, unchanged from Phase 14): cookies
 * are only ever READ here (reading during render is fine); they're
 * cleared as a side effect of `createCheckoutSessionAction` in
 * `subscriptionActions.ts`, a real Server Action, once a plan is actually
 * chosen. Until then they simply expire on their own (1 hour) — harmless
 * either way.
 */
export default async function OnboardingPage() {
  const { db, session } = await requireContext();

  const store = await cookies();
  const rawIntendedPlan = store.get(INTENDED_PLAN_COOKIE_NAME)?.value;
  const intendedPlanId = rawIntendedPlan && isPlanId(rawIntendedPlan) ? rawIntendedPlan : undefined;
  const rawIntendedInterval = store.get(INTENDED_INTERVAL_COOKIE_NAME)?.value;
  const intendedInterval = rawIntendedInterval && isBillingInterval(rawIntendedInterval) ? rawIntendedInterval : undefined;
  const trialDays = getTrialDaysForNewSubscription();

  // Re-derived here purely to drive this page's own copy/button label —
  // `createCheckoutSessionForPlan` re-derives the SAME state again,
  // authoritatively, server-side regardless of what this page shows, so a
  // stale or tampered client can never grant access it isn't entitled to.
  const subscription = await getSubscription(db, session);
  const entitlementState = await getEntitlementStateForSession(db, session);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Choose your plan</h1>
        <p className="text-ink-soft">
          {entitlementState === "trialing" ? (
            <>
              You&rsquo;re already on your <span className="font-medium text-ink">{trialDays}-day free trial</span>{" "}
              — no card on file, full access right now. Pick a plan below whenever you&rsquo;re ready to add
              billing, or keep exploring and come back to this later.
            </>
          ) : entitlementState === "trial_expired" ? (
            <>
              Your {trialDays}-day free trial has ended. Choose a plan below to keep creating quotes — a card
              is required, and billing begins immediately.
            </>
          ) : (
            <>Choose a plan below — a card is required, and billing begins immediately.</>
          )}
        </p>
      </div>
      <PlanSelector
        initialPlanId={intendedPlanId}
        initialInterval={intendedInterval}
        billingIsConfigured={billingConfigured()}
        trialDays={trialDays}
        entitlementState={entitlementState}
        trialEndsAt={subscription?.trialEndsAt}
      />
    </div>
  );
}
