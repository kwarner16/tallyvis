import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { GROWTH_DEFAULTS, type GrowthJobType } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as jobsRepo from "../repositories/growthJobs";
import type { GrowthJob } from "../repositories/growthJobs";

export type { GrowthJob } from "../repositories/growthJobs";

/**
 * Autonomous Growth Engine, Phase 1 — the durable job queue (see
 * docs/decisions/0044-autonomous-growth-engine.md, adjustment #1). The
 * enqueue/claim/complete/fail functions below are internal (called only
 * from other admin-gated services or from CRON_SECRET-verified cron
 * routes — see growthCron.ts) and have no cross-tenant data of their
 * own to leak. The two `*Admin`-suffixed read functions ARE reachable
 * from admin pages and independently re-check admin access, the same
 * defense-in-depth every other admin service in this codebase
 * establishes.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export interface EnqueueGrowthJobInput {
  jobType: GrowthJobType;
  targetType: string;
  targetId?: string;
  scheduledFor?: string;
  payload?: Record<string, unknown>;
}

export async function enqueueGrowthJob(db: Queryable, input: EnqueueGrowthJobInput): Promise<GrowthJob> {
  return jobsRepo.insertGrowthJob(db, { ...input, maxAttempts: GROWTH_DEFAULTS.jobMaxAttempts });
}

/** Enqueues a job only if no pending/claimed job of this type+target already exists — the "don't pile up duplicate recurring sweeps" guard used by build_campaign_queue's self-rescheduling. */
export async function enqueueGrowthJobIfAbsent(db: Queryable, input: EnqueueGrowthJobInput): Promise<GrowthJob | undefined> {
  if (input.targetId && (await jobsRepo.hasPendingJobForTarget(db, input.jobType, input.targetId))) return undefined;
  return enqueueGrowthJob(db, input);
}

export async function claimGrowthJobs(db: Queryable, jobType: GrowthJobType, workerId: string, batchSize = GROWTH_DEFAULTS.jobBatchSize): Promise<GrowthJob[]> {
  return jobsRepo.claimGrowthJobRows(db, jobType, workerId, batchSize, GROWTH_DEFAULTS.jobLockMinutes);
}

export async function completeGrowthJob(db: Queryable, jobId: string): Promise<void> {
  await jobsRepo.completeGrowthJobRow(db, jobId);
}

export async function failGrowthJob(db: Queryable, jobId: string, error: string): Promise<void> {
  await jobsRepo.failGrowthJobRow(db, jobId, error);
}

export async function listRecentGrowthJobsAdmin(db: Queryable, session: AuthSession): Promise<GrowthJob[]> {
  await requireAdmin(db, session);
  return jobsRepo.listRecentGrowthJobs(db);
}

export async function listFailedGrowthJobsAdmin(db: Queryable, session: AuthSession): Promise<GrowthJob[]> {
  await requireAdmin(db, session);
  return jobsRepo.listGrowthJobsByStatus(db, "failed");
}
