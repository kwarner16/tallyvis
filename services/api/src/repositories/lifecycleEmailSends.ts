import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";
import { isUniqueViolation } from "../db/pg/client";

/**
 * TallyVis V2 Phase 4 (2026-12) — one row per (business, kind), ever.
 * `recordLifecycleEmailSent` is called AFTER a real send succeeds — a
 * failed send is never recorded, so a transient provider error doesn't
 * permanently "use up" that business's one shot at a given reminder
 * (the next cron sweep will simply try again). The `UNIQUE(business_id,
 * kind)` constraint is the actual idempotency guarantee — this function
 * swallows the resulting conflict rather than treating it as an error,
 * the same `isUniqueViolation` pattern `trialGrants.ts` already uses.
 */
export async function hasLifecycleEmailBeenSent(db: Queryable, businessId: string, kind: string): Promise<boolean> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM lifecycle_email_sends WHERE business_id = $1 AND kind = $2`,
    [businessId, kind],
  );
  return result.rows.length > 0;
}

export async function recordLifecycleEmailSent(db: Queryable, businessId: string, kind: string): Promise<void> {
  try {
    await db.query(`INSERT INTO lifecycle_email_sends (id, business_id, kind, sent_at) VALUES ($1, $2, $3, $4)`, [
      makeId("lifecycle_email"),
      businessId,
      kind,
      new Date().toISOString(),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) return;
    throw err;
  }
}

/**
 * The cron sweep's one and only "who's eligible for X reminder" query
 * shape — every kind below reduces to the same three conditions: not
 * already sent this kind, created/eligible-since far enough in the
 * past, and (for onboarding reminders) still incomplete. Kept as plain,
 * separate queries rather than one parameterized mega-query — each is
 * short enough to read at a glance, and the eligibility logic genuinely
 * differs per kind (onboarding reminders key off `created_at`; trial
 * reminders key off `subscriptions.trial_ends_at`).
 */
export interface EligibleBusinessRow {
  id: string;
  email: string;
  name: string;
}

export async function listBusinessesEligibleForOnboardingReminder(
  db: Queryable,
  kind: string,
  olderThanIso: string,
): Promise<EligibleBusinessRow[]> {
  const result = await db.query<EligibleBusinessRow>(
    `SELECT b.id, b.email, b.name
     FROM businesses b
     WHERE b.created_at <= $1
       AND b.onboarding_published_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM lifecycle_email_sends l WHERE l.business_id = b.id AND l.kind = $2
       )`,
    [olderThanIso, kind],
  );
  return result.rows;
}

/**
 * Shared by the 7-day/1-day "trial ending soon" reminders AND the
 * "trial expired" notice — all three reduce to the same shape: still
 * stored as `trialing` (never flipped by a background job — see
 * `resolveEffectiveStatus`'s own comment on why that's resolved at READ
 * time instead), `trial_ends_at` at or before `trialEndsAtOrBefore`
 * (the 7-day/1-day calls pass `now + 7|1 days`; the expired-notice call
 * passes plain `now`), and not yet sent for this specific `kind`. Once
 * a trial actually converts to paid, `status` becomes `active` and
 * every one of these three queries stops matching it — no separate
 * "cancel this reminder" step is needed.
 */
export async function listBusinessesEligibleForTrialReminder(
  db: Queryable,
  kind: string,
  trialEndsAtOrBefore: string,
): Promise<EligibleBusinessRow[]> {
  const result = await db.query<EligibleBusinessRow>(
    `SELECT b.id, b.email, b.name
     FROM businesses b
     JOIN subscriptions s ON s.business_id = b.id
     WHERE s.status = 'trialing'
       AND s.trial_ends_at IS NOT NULL
       AND s.trial_ends_at <= $1
       AND NOT EXISTS (
         SELECT 1 FROM lifecycle_email_sends l WHERE l.business_id = b.id AND l.kind = $2
       )`,
    [trialEndsAtOrBefore, kind],
  );
  return result.rows;
}
