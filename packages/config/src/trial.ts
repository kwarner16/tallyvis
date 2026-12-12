/**
 * TallyVis V2 Phase 3 (subscription architecture, 2026-12) — the single
 * authoritative trial policy. REPLACES Phase 14's calendar-based
 * promotion (30 days through a fixed end date, 7 days after) with a
 * PERMANENT 30-day trial for every new, eligible business — no
 * expiration date, no promo window, no credit card. Every trial-length
 * decision point and every piece of trial-terms copy reads from here;
 * nowhere else in the repo should hard-code "30."
 *
 * This is an APPLICATION-managed trial (`services/api`'s
 * `startTrialForNewBusiness`, called automatically inside the signup
 * transaction — see services/auth.ts/services/googleAuth.ts), not a
 * Stripe-Checkout-owned one: a business is granted real product access
 * the moment it signs up, with no Stripe Customer, no Checkout Session,
 * and no payment method on file. Stripe only enters the picture later,
 * if and when the business explicitly chooses to subscribe — see
 * docs/decisions/0016 and the Phase 3 ADR for the architecture this
 * supersedes (Phase 14 Stripe V1 hardening retired the no-card path
 * specifically to force a card at the START of a trial; Phase 3
 * deliberately reverses that decision at the owner's explicit
 * direction, replacing the card-gate with the application-level
 * anti-abuse measures `trial_grants`/`trial_used_at` implement instead
 * — see services/api/src/repositories/trialGrants.ts).
 */
export const TRIAL_DAYS = 30;

/**
 * The trial's bounded AI-estimate allowance — deliberately SEPARATE from
 * (and smaller than) any paid plan's `aiEstimatesPerMonth` (plans.ts):
 * this is a one-time ceiling across the ENTIRE 30-day trial, not a
 * monthly allowance, and exists specifically to bound acquisition cost
 * for a trial that requires no payment method at all. See
 * services/api/src/services/entitlements.ts for where this is enforced.
 */
export const TRIAL_MAX_AI_ESTIMATES = 50;

/** How many industries a trialing (not-yet-paying) business may have active — see entitlements.ts. */
export const TRIAL_MAX_INDUSTRIES = 1;

/**
 * The trial length (in days) a new business should receive. Kept as a
 * function (not a bare constant re-export) purely for call-site
 * compatibility with every existing consumer
 * (`getTrialDaysForNewSubscription()` — apps/web's Pricing/Faq, apps/app's
 * onboarding page/PlanSelector, services/api's subscriptions.ts) — the
 * `now` parameter is accepted but intentionally unused now that the
 * length is a flat constant; kept so no caller needs to change its own
 * call shape when the promotional-calendar logic was removed.
 */
export function getTrialDaysForNewSubscription(_now: Date = new Date()): number {
  return TRIAL_DAYS;
}
