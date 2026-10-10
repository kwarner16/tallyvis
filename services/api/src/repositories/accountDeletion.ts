import type { Queryable } from "../db/pg/client";

/**
 * Deletes every row this business (and its users) own — enumerated
 * directly from the actual schema (grepped across every migration file,
 * see docs/decisions/0019-account-settings-and-google-auth.md), not a
 * hand-maintained list that could silently fall out of sync with a future
 * migration. Order matters: children before parents, so foreign-key
 * enforcement (always on in Postgres) never blocks a step.
 *
 * 2026-10 production incident fix: this list was never revisited after
 * migrations 0006/0014/0015/0017 added new tables referencing
 * `businesses`/`users` — `benchmark_cases`/`feedback` were simply missing
 * (plain business-owned data, now deleted like everything else below),
 * and `creator_referrals`/`creator_commissions`/
 * `sales_calls.started_by_user_id` are NOT NULL foreign keys that made
 * deleting the business itself impossible the moment any of those rows
 * existed — the actual production failure
 * ("...violates foreign key constraint creator_referrals_business_id_fkey").
 * Those three are DETACHED (their now-nullable business/user reference
 * set to NULL — see migration 0020), never deleted: a creator commission/
 * referral is a financial/audit record Kyle may already owe or have paid
 * a real creator for, and `creator_commissions`' own 0015 migration
 * comment is explicit that a commission row is "KEPT, never deleted, for
 * audit purposes" even once reversed — the same reasoning extends to the
 * referral that made it attributable, and to who-ran-which-internal-
 * sales-call once that admin's own account is gone. The amounts/history
 * themselves live in other columns entirely, so detaching loses nothing
 * but the now-meaningless link to a business/user row that's about to
 * stop existing.
 *
 * `password_reset_tokens`/`auth_identities` key off `user_id`, not
 * `business_id` directly, so those two use a subquery rather than a
 * simple equality match; `sessions` happens to also carry `business_id`
 * (a deliberate denormalization from Phase 9), so it doesn't need one.
 *
 * Callers are responsible for wrapping this in a transaction (`db` should
 * be a `withTransaction()` callback's `tx`, not the bare pool) and for any
 * Stripe-side cancellation that must happen BEFORE this runs — see
 * `services/accountDeletion.ts`, which is the only intended caller.
 */
export async function deleteAllBusinessData(db: Queryable, businessId: string): Promise<void> {
  // Detach retained audit/financial records FIRST (while `users` still
  // exists, for the sales_calls subquery below) — never delete these.
  await db.query(`UPDATE creators SET business_id = NULL WHERE business_id = $1`, [businessId]);
  await db.query(`UPDATE creator_referrals SET business_id = NULL WHERE business_id = $1`, [businessId]);
  await db.query(`UPDATE creator_commissions SET business_id = NULL WHERE business_id = $1`, [businessId]);
  await db.query(
    `UPDATE sales_calls SET started_by_user_id = NULL WHERE started_by_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );
  // Creator Applications + Autonomous Growth Engine (migrations
  // 0021-0025 — see docs/decisions/0043-0046) add six more nullable FKs
  // to `users(id)`/`businesses(id)` with no ON DELETE clause, the same
  // RESTRICT-by-default hazard as creator_referrals/creator_commissions/
  // sales_calls above (grepped directly against every 0021-0027
  // migration file, same discipline as this function's own docstring).
  // All six are shared growth-engine/review infrastructure, not this
  // business's own data — detached, never deleted.
  await db.query(
    `UPDATE creator_applications SET reviewed_by_user_id = NULL WHERE reviewed_by_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );
  await db.query(`UPDATE growth_leads SET converted_business_id = NULL WHERE converted_business_id = $1`, [businessId]);
  await db.query(
    `UPDATE growth_deliverability_checks SET checked_by_user_id = NULL WHERE checked_by_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );
  await db.query(
    `UPDATE growth_settings SET kill_switch_set_by_user_id = NULL WHERE kill_switch_set_by_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );
  await db.query(
    `UPDATE growth_audit_log SET actor_user_id = NULL WHERE actor_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );
  await db.query(
    `UPDATE growth_sending_account_credentials SET connected_by_user_id = NULL WHERE connected_by_user_id IN (SELECT id FROM users WHERE business_id = $1)`,
    [businessId],
  );

  await db.query(`DELETE FROM benchmark_cases WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM feedback WHERE business_id = $1`, [businessId]);
  // business_acquisition (SEO Growth Engine phase 2 — see
  // docs/decisions/0048-acquisition-attribution.md) is plain marketing
  // analytics, not a financial/audit record — deleted outright, same as
  // benchmark_cases/feedback above, never detached like
  // creator_referrals/creator_commissions.
  await db.query(`DELETE FROM business_acquisition WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM job_outcomes WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM quote_share_tokens WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM quotes WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM customers WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM pricing_configurations WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM billing_charges WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM subscriptions WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (SELECT id FROM users WHERE business_id = $1)`, [businessId]);
  await db.query(`DELETE FROM auth_identities WHERE user_id IN (SELECT id FROM users WHERE business_id = $1)`, [businessId]);
  await db.query(`DELETE FROM sessions WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM users WHERE business_id = $1`, [businessId]);
  await db.query(`DELETE FROM businesses WHERE id = $1`, [businessId]);
}
