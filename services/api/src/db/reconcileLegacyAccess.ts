/**
 * TallyVis V2 Phase 4 (2026-12) — READ-ONLY founder reconciliation report
 * for migration 0028's heuristic grandfathering backfill (see that
 * migration file's own comment for exactly what it auto-grants and why).
 * This script writes nothing, ever — it has no `--apply` mode, unlike
 * `reconcileProviderStatus.ts`'s sibling pattern, specifically because
 * the brief calls for an explicit OWNER decision on ambiguous accounts,
 * never an automated one.
 *
 * Lists every business with no subscription row at all, split into two
 * buckets:
 *   - "Auto-grandfathered" — the migration's heuristic already granted
 *     these access (activated, and/or has a real quote on file). Printed
 *     for visibility/audit, not because any action is needed.
 *   - "NEEDS REVIEW" — no subscription row AND no activity signal. These
 *     resolve to `no_record` (no access) under the new entitlement
 *     rules. Some may be genuinely abandoned/test accounts; some may be
 *     a real customer the owner wants to keep happy regardless. This
 *     script only surfaces them with enough context to decide — it does
 *     not decide for you. Run `grant-legacy-access <email> <reason>` for
 *     any business you want to keep access for.
 *
 * Usage:
 *   pnpm --filter @tallyvis/api reconcile-legacy-access
 */
import { getDb } from "./pg/client";

interface Row {
  id: string;
  name: string;
  email: string;
  created_at: string;
  activated_at: string | null;
  legacy_access_grandfathered: boolean;
  quote_count: string;
}

async function main() {
  const db = getDb();

  const result = await db.query<Row>(
    `SELECT
       b.id,
       b.name,
       b.email,
       b.created_at,
       b.activated_at,
       b.legacy_access_grandfathered,
       COUNT(q.id)::text AS quote_count
     FROM businesses b
     LEFT JOIN quotes q ON q.business_id = b.id
     WHERE b.id NOT IN (SELECT business_id FROM subscriptions)
     GROUP BY b.id, b.name, b.email, b.created_at, b.activated_at, b.legacy_access_grandfathered
     ORDER BY b.created_at ASC`,
  );

  const autoGrandfathered = result.rows.filter((r) => r.legacy_access_grandfathered);
  const needsReview = result.rows.filter((r) => !r.legacy_access_grandfathered);

  console.log(`\n=== Businesses with no subscription row: ${result.rows.length} total ===\n`);

  console.log(`--- Auto-grandfathered (activity signal found): ${autoGrandfathered.length} ---`);
  for (const r of autoGrandfathered) {
    console.log(
      `  ${r.email}  "${r.name}"  created=${r.created_at}  activated=${r.activated_at ?? "no"}  quotes=${r.quote_count}`,
    );
  }

  console.log(`\n--- NEEDS REVIEW (no activity signal, currently NO access): ${needsReview.length} ---`);
  for (const r of needsReview) {
    console.log(
      `  ${r.email}  "${r.name}"  created=${r.created_at}  activated=${r.activated_at ?? "no"}  quotes=${r.quote_count}`,
    );
  }

  if (needsReview.length > 0) {
    console.log(
      `\nTo grant any of the above:  pnpm --filter @tallyvis/api grant-legacy-access <email> "<reason>"`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
