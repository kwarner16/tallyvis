import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { markBusinessActivated as markBusinessActivatedRepo } from "../repositories/businesses";
import { getCurrentBusiness } from "./business";
import { getActiveConfiguration } from "./pricing";
import { getSubscription } from "./subscriptions";

/**
 * Setup/progress signals shown on the dashboard checklist — NEVER read by
 * `isActivated` (see ADR 0043's "Causal activation" addendum).
 *
 * `planChosen`, `pricingCustomized`, and `estimatorBranded` are unchanged
 * from the original audit: monetization and cosmetic/tuning polish, never
 * evidence TallyVis has already worked for this business.
 *
 * `embedEverLoaded` replaces what used to be called `websiteInstalled`.
 * Renamed because an audit of the actual code path proved the old name
 * overclaimed what `Business.embedLastSeenAt` proves: `/embed/[id]`
 * touches it on EVERY load, including the dashboard's OWN live-preview
 * iframe on `/dashboard/website` (`WebsiteInstallClient.tsx` points that
 * iframe's `src` straight at the same public embed route) — so simply
 * opening your own Website settings page sets this, with no real
 * installation and no submitted estimate involved at all. It is real
 * signal (the embed route resolved for a real, valid business) but it is
 * NOT proof of external installation, and was never safe to call
 * "installed." Kept only as an honest, optional progress indicator.
 */
export interface OnboardingProgress {
  planChosen: boolean;
  /** True once pricing has been edited past the auto-applied default (version > 1) — NOT whether pricing is usable, which it already is from the moment of signup. */
  pricingCustomized: boolean;
  estimatorBranded: boolean;
  /** NOT proof of real external installation — see this interface's own comment. */
  embedEverLoaded: boolean;
}

export interface ActivationStatus extends OnboardingProgress {
  isActivated: boolean;
  /** Mirrors `Business.activatedAt` — see that field's own comment. */
  activatedAt?: string;
}

/**
 * Reads the business's current activation/progress status. `isActivated`
 * is now a pure read of `Business.activatedAt` — it is no longer derived
 * from live proxy signals at read time (that was Phase 2's
 * `websiteInstalled && testEstimateRun`, confirmed too weak: a business
 * that merely opened its embed once, then separately created an
 * unrelated manual quote via the dashboard's own "New quote" flow, could
 * satisfy both without ever running a real customer-facing submission —
 * see ADR 0043). `activatedAt` is now stamped exactly once, at the real
 * causal event, by `recordActivationFromPublicEstimatorSubmission` below —
 * see that function's own comment for where it's called from.
 */
export async function getActivationStatus(db: Queryable, session: AuthSession): Promise<ActivationStatus> {
  const [business, subscription, pricingConfiguration] = await Promise.all([
    getCurrentBusiness(db, session),
    getSubscription(db, session),
    getActiveConfiguration(db, session),
  ]);

  const progress: OnboardingProgress = {
    planChosen: subscription !== undefined,
    pricingCustomized: pricingConfiguration.version > 1,
    estimatorBranded: Boolean(business.logoUrl || business.brandColor),
    embedEverLoaded: Boolean(business.embedLastSeenAt),
  };

  return {
    ...progress,
    isActivated: business.activatedAt !== undefined,
    activatedAt: business.activatedAt,
  };
}

/**
 * The ONE place `Business.activatedAt` is ever written. Called only from
 * `services/quotes.ts`'s `createQuotePublic`, after a real quote has
 * already been successfully persisted through the public, embed-resolved
 * estimator — the one code path that proves a business's actual
 * customer-facing estimator produced a real result, as opposed to the
 * dashboard's own manual "New quote" flow (`createQuote`), which never
 * touches this. Deliberately takes a raw `businessId`, not an
 * `AuthSession` — `createQuotePublic` has no session (the public
 * estimator is anonymous); `businessId` there is always already resolved
 * server-side from a validated embed id (see `resolveEmbedBusiness`),
 * never client-supplied, so this carries the exact same trust boundary
 * every other public-estimator write already does. It does not
 * re-validate that boundary itself — callers are responsible for passing
 * only a server-resolved id, the same rule as `createQuotePublic` itself.
 *
 * Idempotent and race-safe via a single atomic `UPDATE ... SET
 * activated_at = COALESCE(activated_at, $1)` (see
 * `markBusinessActivated`) — never a read-then-write, so two concurrent
 * first-ever submissions for the same business can't double-write or
 * clobber each other; at worst each computes its own `now()`, and
 * whichever statement's `UPDATE` commits last wins, a few-millisecond
 * discrepancy on a historical timestamp that is not worth adding
 * row-level locking to prevent. Deliberately swallow-and-log on failure,
 * never thrown back to the caller — this is a side effect of a
 * successful quote, not a precondition for one; a transient failure here
 * must never cause a real customer's submission to appear to fail.
 */
export async function recordActivationFromPublicEstimatorSubmission(
  db: Queryable,
  businessId: string,
): Promise<void> {
  try {
    await markBusinessActivatedRepo(db, businessId);
  } catch (err) {
    console.error("recordActivationFromPublicEstimatorSubmission: failed to stamp activation:", err);
  }
}
