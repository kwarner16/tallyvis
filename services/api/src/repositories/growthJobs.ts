import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 — the durable job queue (see
 * docs/decisions/0044-autonomous-growth-engine.md, adjustment #1). Every
 * Vercel Cron route is a thin trigger that calls `claimGrowthJobs` and
 * processes the returned batch — no cron route ever scans/mutates
 * business rows directly.
 */

export interface GrowthJob {
  id: string;
  jobType: string;
  targetType: string;
  targetId?: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  claimedBy?: string;
  claimedAt?: string;
  lockExpiresAt?: string;
  scheduledFor: string;
  payload: Record<string, unknown>;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthJobRow {
  id: string;
  job_type: string;
  target_type: string;
  target_id: string | null;
  status: string;
  attempts: number;
  max_attempts: number;
  claimed_by: string | null;
  claimed_at: string | null;
  lock_expires_at: string | null;
  scheduled_for: string;
  payload_json: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function toGrowthJob(row: GrowthJobRow): GrowthJob {
  return {
    id: row.id,
    jobType: row.job_type,
    targetType: row.target_type,
    targetId: row.target_id ?? undefined,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    claimedBy: row.claimed_by ?? undefined,
    claimedAt: row.claimed_at ?? undefined,
    lockExpiresAt: row.lock_expires_at ?? undefined,
    scheduledFor: row.scheduled_for,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    lastError: row.last_error ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface EnqueueGrowthJobInput {
  jobType: string;
  targetType: string;
  targetId?: string;
  scheduledFor?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
}

export async function insertGrowthJob(db: Queryable, input: EnqueueGrowthJobInput): Promise<GrowthJob> {
  const id = makeId("growthjob");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_jobs (id, job_type, target_type, target_id, status, max_attempts, scheduled_for, payload_json, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $8)`,
    [id, input.jobType, input.targetType, input.targetId ?? null, input.maxAttempts ?? 5, input.scheduledFor ?? now, JSON.stringify(input.payload ?? {}), now],
  );
  const result = await db.query<GrowthJobRow>(`SELECT * FROM growth_jobs WHERE id = $1`, [id]);
  return toGrowthJob(result.rows[0]!);
}

/**
 * Claims a bounded batch of due jobs of one `jobType` — `FOR UPDATE SKIP
 * LOCKED` makes two concurrent cron invocations claim disjoint sets, and
 * a job whose `lock_expires_at` lease has expired (a crashed/timed-out
 * previous run) becomes reclaimable again automatically.
 */
export async function claimGrowthJobRows(
  db: Queryable,
  jobType: string,
  workerId: string,
  limit: number,
  lockMinutes: number,
): Promise<GrowthJob[]> {
  // Every timestamp is computed in JS and passed as a plain ISO string
  // parameter — this schema's own convention (every other migration's
  // comment: "ISO-string TEXT timestamp columns, never a SQL date
  // function") specifically so `scheduled_for`/`lock_expires_at` always
  // compare correctly, as plain strings, against values the rest of the
  // app wrote with `new Date().toISOString()`. A bare SQL `now()::text`
  // would format differently (space-separated, timezone-suffixed,
  // 6-digit microseconds) and silently break those string comparisons.
  const nowIso = new Date().toISOString();
  const lockExpiresAtIso = new Date(Date.now() + lockMinutes * 60_000).toISOString();
  const result = await db.query<GrowthJobRow>(
    `UPDATE growth_jobs SET status = 'claimed', claimed_by = $1, claimed_at = $2,
       lock_expires_at = $3, attempts = attempts + 1, updated_at = $2
     WHERE id IN (
       SELECT id FROM growth_jobs
       WHERE job_type = $4 AND scheduled_for <= $2 AND attempts < max_attempts
         AND (status = 'pending' OR (status = 'claimed' AND lock_expires_at < $2))
       ORDER BY scheduled_for ASC
       LIMIT $5
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [workerId, nowIso, lockExpiresAtIso, jobType, limit],
  );
  return result.rows.map(toGrowthJob);
}

export async function completeGrowthJobRow(db: Queryable, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.query(`UPDATE growth_jobs SET status = 'succeeded', updated_at = $1 WHERE id = $2`, [now, id]);
}

/** On failure: goes back to `pending` (immediately reclaimable) if attempts remain, else `failed` terminal — surfaced in the admin Queue page. */
export async function failGrowthJobRow(db: Queryable, id: string, error: string): Promise<void> {
  const now = new Date().toISOString();
  await db.query(
    `UPDATE growth_jobs SET status = CASE WHEN attempts < max_attempts THEN 'pending' ELSE 'failed' END, last_error = $1, updated_at = $2 WHERE id = $3`,
    [error, now, id],
  );
}

export async function listGrowthJobsByStatus(db: Queryable, status: string, limit = 200): Promise<GrowthJob[]> {
  const result = await db.query<GrowthJobRow>(`SELECT * FROM growth_jobs WHERE status = $1 ORDER BY scheduled_for DESC LIMIT $2`, [status, limit]);
  return result.rows.map(toGrowthJob);
}

export async function listRecentGrowthJobs(db: Queryable, limit = 200): Promise<GrowthJob[]> {
  const result = await db.query<GrowthJobRow>(`SELECT * FROM growth_jobs ORDER BY created_at DESC LIMIT $1`, [limit]);
  return result.rows.map(toGrowthJob);
}

/** Whether a pending/claimed `build_campaign_queue` job already exists for this campaign — avoids piling up duplicate recurring-sweep jobs if the cron fires before the previous run finished. */
export async function hasPendingJobForTarget(db: Queryable, jobType: string, targetId: string): Promise<boolean> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*) AS count FROM growth_jobs WHERE job_type = $1 AND target_id = $2 AND status IN ('pending', 'claimed')`,
    [jobType, targetId],
  );
  return Number(result.rows[0]?.count ?? 0) > 0;
}
