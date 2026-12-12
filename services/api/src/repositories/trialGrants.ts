import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";
import { isUniqueViolation } from "../db/pg/client";

/**
 * TallyVis V2 Phase 3 (2026-12) — a deletion-resistant ledger of which
 * email addresses have ever been granted a free trial, keyed by
 * normalized email rather than businessId. See migration 0028's own
 * comment for exactly why this table exists: `trial_used_at` (the
 * existing, Phase 14-era marker) lives on the `subscriptions` row,
 * which `repositories/accountDeletion.ts`'s `deleteAllBusinessData`
 * deletes outright — before this table existed, deleting an account and
 * signing up again with the SAME email was a complete trial-reset
 * loophole, confirmed by reading that deletion code directly, not
 * assumed. This table is never touched by account deletion, so the
 * record survives.
 *
 * This does NOT prevent someone from using a genuinely different real
 * email address to claim a second trial — no identity verification
 * beyond "is this exact email string new" exists in this codebase, and
 * building one (phone verification, device fingerprinting, a paid
 * fraud-detection service) is out of scope here and was not purchased
 * per this phase's own instructions. Documented as a known, residual
 * limitation — see the implementation report.
 */

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** True if this exact email has ever been granted a trial before — including for a business that was later deleted. */
export async function hasEmailAlreadyUsedTrial(db: Queryable, email: string): Promise<boolean> {
  const result = await db.query<{ id: string }>(`SELECT id FROM trial_grants WHERE normalized_email = $1`, [
    normalizeEmail(email),
  ]);
  return result.rows.length > 0;
}

/**
 * Records that `email` has now been granted a trial — called exactly
 * once, from inside the same transaction that creates the business and
 * stamps `subscriptions.trial_used_at` (see
 * `services/subscriptions.ts`'s `startTrialForNewBusiness`). A UNIQUE
 * violation here (a concurrent duplicate signup racing this same email)
 * is swallowed, not thrown — the caller's OWN transaction already has
 * `users.email UNIQUE` as the real race-safe guarantee against a
 * literal duplicate account; this ledger only adds the "survives
 * deletion" property on top, so losing a race to insert the SAME email
 * twice is a harmless no-op, not a real error.
 */
export async function recordTrialGrant(db: Queryable, email: string, businessId: string): Promise<void> {
  try {
    await db.query(
      `INSERT INTO trial_grants (id, normalized_email, business_id, granted_at) VALUES ($1, $2, $3, $4)`,
      [makeId("trial_grant"), normalizeEmail(email), businessId, new Date().toISOString()],
    );
  } catch (err) {
    if (isUniqueViolation(err)) return;
    throw err;
  }
}
