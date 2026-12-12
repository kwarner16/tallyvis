import { getPlan, isPlanId, TRIAL_MAX_AI_ESTIMATES, type PlanId } from "@tallyvis/config";
import type { Business } from "@tallyvis/types";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { getBusinessById } from "../repositories/businesses";
import type { Subscription } from "../repositories/subscriptions";
import { resolveEffectiveStatus, getSubscription } from "./subscriptions";
import { hasComplimentaryAccess } from "./creators";
import { recordAiUsageIfAllowed, getUsageCount, currentBillingPeriodKey, type RecordAiUsageResult } from "../repositories/aiUsage";

/**
 * TallyVis V2 Phase 3 (2026-12) — the ONE centralized entitlement
 * authority. Every surface that needs to know "can this business do X
 * right now" — quote creation (`services/quotes.ts`), AI analysis
 * (`services/aiAnalysis.ts`), dashboard usage display, future industry/
 * team-member/branding checks — reads through this file, never
 * re-derives its own notion of access. See the implementation report's
 * "existing entitlement loophole resolution" section for the full
 * before/after.
 *
 * Resolution order (first match wins — this is the complete, exhaustive
 * list, matching the brief's own enumerated states):
 *   1. `complimentary`   — TallyVis Founding Creator complimentary access
 *                          (pre-existing mechanism, `services/creators.ts`'s
 *                          `hasComplimentaryAccess` — reused unchanged,
 *                          not duplicated).
 *   2. `grandfathered`   — `business.legacyAccessGrandfathered` (migration
 *                          0028's reconciliation backfill, or the explicit
 *                          `grant-legacy-access` CLI script afterward).
 *   3. `no_record`       — no subscription row AND not grandfathered/
 *                          complimentary. THIS is the loophole fix: Phase
 *                          14 treated this as full access; Phase 3 treats
 *                          it as NO access. In practice this should be
 *                          vanishingly rare for any NEW business, since
 *                          Phase 3's automatic trial-at-signup
 *                          (`startTrialForNewBusiness`) always creates a
 *                          subscription row before a business can ever be
 *                          used — this state exists for defense in depth
 *                          and for any signup path that somehow bypasses
 *                          it (a bug, not a feature).
 *   4. `trialing`        — a real, unexpired trial (the stored status is
 *                          "trialing" and `trialEndsAt` hasn't passed).
 *   5. `trial_expired`   — the stored status is still "trialing" but
 *                          `trialEndsAt` has passed (resolved at READ
 *                          time, same as the existing
 *                          `resolveEffectiveStatus` already does — no
 *                          background job required to flip this).
 *   6. `past_due_active` — Stripe reports `past_due` but TallyVis still
 *                          grants access during Stripe's own dunning
 *                          grace period (unchanged policy from Phase 14 —
 *                          see `hasProductAccess`'s original comment).
 *   7. `active`          — a genuinely active paid subscription.
 *   8. `canceled`        — Stripe has fully given up (canceled/unpaid/
 *                          incomplete_expired/paused — all of Phase 14's
 *                          existing "expired" bucket, renamed here only
 *                          for a clearer admin-facing label; the stored
 *                          `status` value on the row is unchanged).
 *   9. `incomplete`      — a Checkout session was created but no
 *                          subscription-lifecycle webhook has confirmed a
 *                          real status yet.
 *
 * "Internal development accounts" (the brief's own phrase) has no
 * existing mechanism to distinguish from any other business in this
 * codebase — `users.is_admin` governs ADMIN DASHBOARD access, not
 * product entitlement, and no "staff account" concept exists. Not
 * invented here; an admin's own business is resolved through the exact
 * same states as anyone else's. Reported, not assumed, in the
 * implementation report.
 */
export type EntitlementState =
  | "complimentary"
  | "grandfathered"
  | "no_record"
  | "trialing"
  | "trial_expired"
  | "past_due_active"
  | "active"
  | "canceled"
  | "incomplete";

const ACCESS_GRANTING_STATES: ReadonlySet<EntitlementState> = new Set([
  "complimentary",
  "grandfathered",
  "trialing",
  "past_due_active",
  "active",
]);

export interface EntitlementContext {
  business: Pick<Business, "id" | "legacyAccessGrandfathered">;
  subscription: Subscription | undefined;
  isComplimentary: boolean;
}

export function resolveEntitlementState(ctx: EntitlementContext, now: number = Date.now()): EntitlementState {
  if (ctx.isComplimentary) return "complimentary";
  if (ctx.business.legacyAccessGrandfathered) return "grandfathered";
  if (!ctx.subscription) return "no_record";

  const stored = ctx.subscription.status;
  const resolved = resolveEffectiveStatus(ctx.subscription, now);

  if (stored === "trialing") return resolved === "expired" ? "trial_expired" : "trialing";
  if (resolved === "active" && ctx.subscription.providerStatus === "past_due") return "past_due_active";
  if (resolved === "active") return "active";
  if (resolved === "canceled") return "canceled";
  if (resolved === "expired") return "canceled";
  return "incomplete";
}

export function hasAccessForState(state: EntitlementState): boolean {
  return ACCESS_GRANTING_STATES.has(state);
}

/** Loads everything `resolveEntitlementState` needs for one business, in two queries (no caller should assemble this by hand). */
export async function buildEntitlementContext(
  db: Queryable,
  business: Pick<Business, "id" | "legacyAccessGrandfathered">,
  subscription: Subscription | undefined,
): Promise<EntitlementContext> {
  const isComplimentary = await hasComplimentaryAccess(db, business.id);
  return { business, subscription, isComplimentary };
}

/**
 * The resolved plan to measure a business's AI allowance against, per
 * state:
 *   - `trialing`: the trial's own bounded, one-time ceiling
 *     (`TRIAL_MAX_AI_ESTIMATES`, counted across the WHOLE trial, scope
 *     `"trial"` — never reset monthly, unlike a paid plan).
 *   - `active`/`past_due_active`: the subscribed plan's real monthly
 *     allowance, scope = the current UTC `"YYYY-MM"` period.
 *   - `complimentary`/`grandfathered`: NOT unbounded (the brief: "Do not
 *     permit unlimited paid AI provider usage" applies here too) — a
 *     deliberate, generous safety-net ceiling (the highest real paid
 *     plan's own monthly allowance, Pro's), framed as cost protection
 *     for an edge case, never as a business-model limit on these
 *     businesses. A judgment call — see the implementation report.
 *   - every other state: zero. `requireProductAccess`-style gates
 *     already block these businesses from reaching AI analysis at all
 *     in the real customer/dashboard flow; this is defense in depth,
 *     not the primary gate.
 */
export function resolveAiAllowance(state: EntitlementState, planId: string | undefined, now: Date = new Date()): { limit: number; scope: string } {
  if (state === "trialing") return { limit: TRIAL_MAX_AI_ESTIMATES, scope: "trial" };
  if (state === "active" || state === "past_due_active") {
    const plan = planId && isPlanId(planId) ? getPlan(planId) : undefined;
    return { limit: plan?.entitlements.aiEstimatesPerMonth ?? 0, scope: currentBillingPeriodKey(now) };
  }
  if (state === "complimentary" || state === "grandfathered") {
    const safetyNetPlan = getPlan("pro" satisfies PlanId);
    return { limit: safetyNetPlan?.entitlements.aiEstimatesPerMonth ?? 0, scope: currentBillingPeriodKey(now) };
  }
  return { limit: 0, scope: currentBillingPeriodKey(now) };
}

/**
 * Whether Tallyvis's own branding should be hidden for this business right
 * now (`StepShell.tsx`'s `PoweredByTallyvis`) — the one plan-feature
 * entitlement (besides AI usage) actually enforced today. `trialing` maps
 * to the Growth plan's own value, not whatever `planId` the trial happens
 * to be nominally tracking: the brief is explicit that trial access is
 * "currently-implemented Growth features," and Growth is also the
 * default trial `planId` (`startTrialForNewBusiness`) — this reads it off
 * `PLANS` either way rather than assuming today's default never changes.
 * `complimentary`/`grandfathered` use the same Pro-level safety-net
 * framing as `resolveAiAllowance` above. No access at all (`no_record`/
 * `trial_expired`/`canceled`/`incomplete`) always shows Tallyvis's own
 * branding — the safe, fail-closed default.
 */
export function hasBrandingRemovalEntitlement(state: EntitlementState, planId: string | undefined): boolean {
  if (!hasAccessForState(state)) return false;
  if (state === "trialing") return getPlan("growth" satisfies PlanId)?.entitlements.removesTallyvisBranding ?? false;
  if (state === "complimentary" || state === "grandfathered") {
    return getPlan("pro" satisfies PlanId)?.entitlements.removesTallyvisBranding ?? false;
  }
  const plan = planId && isPlanId(planId) ? getPlan(planId) : undefined;
  return plan?.entitlements.removesTallyvisBranding ?? false;
}

export class EntitlementError extends Error {
  readonly reason: "no-access" | "usage-limit";
  constructor(message: string, reason: "no-access" | "usage-limit") {
    super(message);
    this.name = "EntitlementError";
    this.reason = reason;
  }
}

/**
 * The one function every AI-analysis/quote-creation entry point should
 * call before doing real work (see `services/quotes.ts`'s
 * `requireProductAccess`/`requirePublicProductAccess`, now implemented
 * in terms of this, and `services/aiAnalysis.ts`'s new pre-call check).
 * Throws a categorized `EntitlementError` rather than returning a
 * boolean, so every caller gets the SAME two possible user-facing
 * messages rather than each inventing its own.
 */
export function requireAccess(ctx: EntitlementContext, now: number = Date.now()): EntitlementState {
  const state = resolveEntitlementState(ctx, now);
  if (!hasAccessForState(state)) {
    throw new EntitlementError(
      state === "trial_expired"
        ? "Your TallyVis trial has ended. Choose a plan to keep creating quotes."
        : "Your TallyVis trial or subscription has ended. Reactivate your plan to create new quotes.",
      "no-access",
    );
  }
  return state;
}

/**
 * Enforces the AI-usage allowance for one real analysis attempt —
 * called from `services/aiAnalysis.ts` AFTER `requireAccess` passes and
 * AFTER input validation succeeds (a request that fails validation
 * never reaches the provider, so it must never consume an allowance
 * unit — see aiAnalysis.ts's own comment), but BEFORE the real provider
 * call. `idempotencyKey` should be the SAME dedup key
 * `aiAnalysis.ts` already computes for its short-lived cache, so a
 * genuine client retry of the identical request is never double-charged
 * — see `recordAiUsageIfAllowed`'s own comment.
 */
export async function enforceAiUsageAllowance(
  db: Queryable,
  ctx: EntitlementContext,
  idempotencyKey: string,
  now: Date = new Date(),
): Promise<RecordAiUsageResult> {
  const state = requireAccess(ctx, now.getTime());
  const { limit, scope } = resolveAiAllowance(state, ctx.subscription?.planId, now);
  const result = await recordAiUsageIfAllowed(db, ctx.business.id, scope, idempotencyKey, limit, "success");
  if (!result.recorded && result.reason === "limit-reached") {
    throw new EntitlementError(
      "This business has reached its AI-estimate limit for this period. Manual estimating is still available.",
      "usage-limit",
    );
  }
  return result;
}

/** Read-only, for the dashboard's "visible usage information" requirement — never charges anything. */
export async function getAiUsageSummary(
  db: Queryable,
  ctx: EntitlementContext,
  now: Date = new Date(),
): Promise<{ used: number; limit: number; scope: string }> {
  const state = resolveEntitlementState(ctx, now.getTime());
  const { limit, scope } = resolveAiAllowance(state, ctx.subscription?.planId, now);
  const used = await getUsageCount(db, ctx.business.id, scope);
  return { used, limit, scope };
}

/**
 * The one-call convenience for dashboard pages (`/dashboard/onboarding`,
 * `/dashboard` itself) that just need "what's this business's entitlement
 * state right now" to drive copy/visibility — never used for the real
 * enforcement decision itself (that's always `requireAccess`/
 * `enforceAiUsageAllowance` at the actual point of action, re-derived
 * server-side regardless of what any page already rendered).
 */
export async function getEntitlementStateForSession(
  db: Queryable,
  session: AuthSession,
  now: number = Date.now(),
): Promise<EntitlementState> {
  const business = await getBusinessById(db, session.businessId);
  if (!business) throw new Error("Business not found.");
  const subscription = await getSubscription(db, session);
  const ctx = await buildEntitlementContext(db, business, subscription);
  return resolveEntitlementState(ctx, now);
}

/** Session-scoped convenience wrapping `getAiUsageSummary` — for the dashboard's own usage display, same caveat as `getEntitlementStateForSession` above. */
export async function getAiUsageSummaryForSession(
  db: Queryable,
  session: AuthSession,
  now: Date = new Date(),
): Promise<{ used: number; limit: number; scope: string }> {
  const business = await getBusinessById(db, session.businessId);
  if (!business) throw new Error("Business not found.");
  const subscription = await getSubscription(db, session);
  const ctx = await buildEntitlementContext(db, business, subscription);
  return getAiUsageSummary(db, ctx, now);
}
