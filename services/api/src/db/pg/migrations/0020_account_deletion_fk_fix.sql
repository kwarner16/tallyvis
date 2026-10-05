-- Account deletion production incident fix (2026-10). `deleteAllBusinessData`
-- (repositories/accountDeletion.ts) was written against the schema as it
-- existed at migration 0005 and never revisited as later migrations added
-- new tables that reference `businesses`/`users` — specifically
-- `benchmark_cases`/`feedback` (plain business-owned data it simply never
-- deleted) and `creator_referrals`/`creator_commissions`/
-- `sales_calls.started_by_user_id` (NOT NULL foreign keys with no
-- corresponding deletion OR detachment step at all). Deleting a business
-- that had ever been referred by a Founding Creator failed outright with
-- `update or delete on table "businesses" violates foreign key constraint
-- "creator_referrals_business_id_fkey"` — a real production failure, not
-- hypothetical.
--
-- `creator_referrals`/`creator_commissions` are the one case here that must
-- NOT simply be deleted alongside the business: `creator_commissions`'
-- own 0015 migration comment is explicit that "a reversed commission row
-- is KEPT, never deleted, for audit purposes," and the same financial/
-- audit reasoning applies to a referral row (which is what makes a
-- commission attributable at all) — Kyle still owes/has paid real money
-- to a creator based on these rows regardless of whether the referred
-- business later deletes its own account. These three columns become
-- nullable so `deleteAllBusinessData` can DETACH them (set to NULL,
-- the exact same "no linked business" sentinel `creators.business_id`
-- already uses) instead of either deleting them (destroying the audit
-- trail) or leaving them pointing at a row that's about to stop existing
-- (the FK violation this migration fixes). The money/history itself
-- (creator_id, amounts, status, paid_at, stripe ids, who started a sales
-- call and when) is entirely unaffected — none of it lives in these
-- columns.
--
-- `sales_calls.started_by_user_id` gets the same treatment for the same
-- reason: it is Kyle's own internal sales-activity audit log (see
-- migration 0017's header comment — "nothing here is customer-facing"),
-- keyed to whichever admin user started the call. That admin user's own
-- account being deleted must not retroactively make the call record
-- itself impossible to delete, or get deleted along with it.

ALTER TABLE creator_referrals ALTER COLUMN business_id DROP NOT NULL;
ALTER TABLE creator_commissions ALTER COLUMN business_id DROP NOT NULL;
ALTER TABLE sales_calls ALTER COLUMN started_by_user_id DROP NOT NULL;
