import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * TallyVis V2 Phase 3 (2026-12) — AI usage metering. Tenant-isolated
 * (every read/write scoped by `businessId`), atomic under concurrent
 * requests (see `recordAiUsageIfAllowed`'s own comment), and idempotent
 * (a UNIQUE constraint on `idempotency_key` — see migration 0028).
 */

export interface RecordAiUsageResult {
  /** True if this call actually consumed a new allowance unit; false if it was either a duplicate of an already-recorded request (idempotent no-op) or rejected because the business is already at its limit. */
  recorded: boolean;
  /** Why `recorded` is false — absent when `recorded` is true. */
  reason?: "duplicate" | "limit-reached";
  /** The usage count for this business in this accounting scope AFTER this call (whether or not this specific call added to it). */
  currentCount: number;
  /**
   * TallyVis V2 Phase 4 (2026-12) cross-process cost protection — only
   * meaningful when `reason === "duplicate"`. `true` means the request
   * that originally won this idempotency key has NOT YET finished its
   * real provider call (`completed_at` is still `NULL`) — somewhere,
   * possibly on a different server instance, a real AI call for this
   * exact request is already in flight right now. The caller MUST NOT
   * call the provider again in this case (see
   * `services/api/src/services/aiAnalysis.ts`'s `runAnalysisFor`) —
   * that would be the uncontrolled double-provider-call this field
   * exists to prevent. `false` means the original request already
   * finished (successfully or not), so this is a genuine sequential
   * retry, which Phase 3's original design already allows to proceed.
   */
  leaderStillInFlight?: boolean;
}

/** 'YYYY-MM' in UTC — the monthly accounting key a plan's `aiEstimatesPerMonth` allowance counts against. */
export function currentBillingPeriodKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Atomically records one AI-usage charge IF the business is still under
 * `limit` for the given counting scope — and does so safely under
 * concurrent requests from the SAME business, which a plain
 * "SELECT COUNT(*) then INSERT" would not be (two simultaneous requests
 * could both read the same stale count before either commits, both
 * believe they're under the limit, and both insert — a classic
 * check-then-act race). This uses the same
 * `pg_advisory_xact_lock`-per-logical-key pattern
 * `db/pg/migrate.ts`'s `runMigrations` already established in this
 * codebase for an analogous "serialize concurrent attempts at the same
 * logical resource" need — chosen for consistency, not invented fresh.
 * The lock is scoped to (businessId, countingScope) specifically, so two
 * DIFFERENT businesses' concurrent requests never contend with each
 * other, only two requests for the SAME business in the SAME scope do
 * (which is exactly, and only, where a race could actually cause an
 * over-limit charge).
 *
 * `countingScope` is the trial's own literal `"trial"` (a one-time,
 * not-per-month ceiling across the whole 30-day trial) or a real
 * `billingPeriodKey` like `"2026-12"` (a paid plan's monthly
 * allowance) — see `services/api/src/services/entitlements.ts` for
 * which one a given business should be counted against.
 *
 * `idempotencyKey` is checked FIRST, inside the same locked transaction:
 * an exact repeat of an already-recorded request is a safe no-op
 * (`reason: "duplicate"`) and never counts twice against the limit,
 * regardless of how many times it's retried.
 */
export async function recordAiUsageIfAllowed(
  db: Queryable,
  businessId: string,
  countingScope: string,
  idempotencyKey: string,
  limit: number,
  outcome: string,
): Promise<RecordAiUsageResult> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`tallyvis:ai-usage:${businessId}:${countingScope}`]);

    const existing = await tx.query<{ id: string; completed_at: string | null }>(
      `SELECT id, completed_at FROM ai_usage_events WHERE idempotency_key = $1`,
      [idempotencyKey],
    );
    if (existing.rows[0]) {
      const count = await countUsage(tx, businessId, countingScope);
      return {
        recorded: false,
        reason: "duplicate" as const,
        currentCount: count,
        leaderStillInFlight: existing.rows[0].completed_at === null,
      };
    }

    const currentCount = await countUsage(tx, businessId, countingScope);
    if (currentCount >= limit) {
      return { recorded: false, reason: "limit-reached" as const, currentCount };
    }

    await tx.query(
      `INSERT INTO ai_usage_events (id, business_id, billing_period_key, idempotency_key, outcome, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [makeId("ai_usage"), businessId, countingScope, idempotencyKey, outcome, new Date().toISOString()],
    );
    return { recorded: true, currentCount: currentCount + 1 };
  });
}

/**
 * TallyVis V2 Phase 4 — stamped by the LEADER request (the one that won
 * `recordAiUsageIfAllowed`'s insert) immediately after its real provider
 * call settles, success or failure, always in a `finally` so a thrown
 * provider error can never leave this charge permanently stuck
 * "in flight" for every later retry. See `RecordAiUsageResult.leaderStillInFlight`'s
 * own comment for what this unlocks for a concurrent follower request.
 */
export async function markAiUsageCompleted(db: Queryable, idempotencyKey: string): Promise<void> {
  await db.query(`UPDATE ai_usage_events SET completed_at = $1 WHERE idempotency_key = $2 AND completed_at IS NULL`, [
    new Date().toISOString(),
    idempotencyKey,
  ]);
}

async function countUsage(db: Queryable, businessId: string, countingScope: string): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ai_usage_events WHERE business_id = $1 AND billing_period_key = $2`,
    [businessId, countingScope],
  );
  return Number(result.rows[0]?.count ?? "0");
}

/** Read-only count for the dashboard's "visible usage information" display — same query `recordAiUsageIfAllowed` uses internally, exposed directly so a page load never needs to attempt (and roll back) a real usage-charging transaction just to show a number. */
export async function getUsageCount(db: Queryable, businessId: string, countingScope: string): Promise<number> {
  return countUsage(db, businessId, countingScope);
}
