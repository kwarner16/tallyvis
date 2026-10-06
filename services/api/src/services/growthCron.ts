import type { Queryable } from "../db/pg/client";
import type { GrowthJobType } from "@tallyvis/config";
import { claimGrowthJobs, completeGrowthJob, failGrowthJob } from "./growthJobs";
import { autoQualifyGrowthLead } from "./growthLeads";
import { verifyGrowthLeadEmail } from "./growthVerification";
import { buildCampaignQueue } from "./growthQueueBuilder";
import { scheduleNextFollowUp } from "./growthFollowUps";
import { processDueGrowthSends } from "./growthSending";
import { pollInboundReplies } from "../growthProviders/replyDetection";
import { enqueueGrowthJobIfAbsent } from "./growthJobs";
import { runLeadDiscoveryForCampaign } from "./growthDiscovery";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md, adjustment #1). The
 * ONLY place that dispatches a claimed `growth_jobs` row to its handler
 * — every `apps/app/src/app/api/cron/growth-*` route is a thin
 * CRON_SECRET-verified trigger that calls exactly one function from
 * this file. No cron route scans/mutates business rows directly.
 *
 * `send_touch` is deliberately NOT a `growth_jobs` job type in this
 * implementation — `growth_touches` already has its own
 * `FOR UPDATE SKIP LOCKED` claim mechanism
 * (`claimDueGrowthTouches`/`beginSendingGrowthTouch`), which is a more
 * direct DB-level idempotency guarantee for the one operation (sending)
 * where that matters most. `poll_replies` is also not enqueued as a
 * job (there is nothing to claim — it's an account-scoped sweep, not a
 * per-item queue); the `growth-replies` cron route calls
 * `runGrowthRepliesPoll` below directly, which now (Phase 2, ADR 0047)
 * does real work when `INBOUND_REPLY_PROVIDER=gmail`, still a no-op
 * under the default `manual` provider.
 */

const BATCH_SIZE = 25;

async function processJobType(db: Queryable, jobType: GrowthJobType, workerId: string): Promise<{ claimed: number; succeeded: number; failed: number }> {
  const jobs = await claimGrowthJobs(db, jobType, workerId, BATCH_SIZE);
  let succeeded = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      switch (job.jobType) {
        case "qualify_lead":
          if (job.targetId) await autoQualifyGrowthLead(db, job.targetId);
          break;
        case "verify_email":
          if (job.targetId) await verifyGrowthLeadEmail(db, job.targetId);
          break;
        case "build_campaign_queue":
          if (job.targetId) await buildCampaignQueue(db, job.targetId);
          break;
        case "schedule_followup": {
          const payload = job.payload as { campaignId?: string; afterTouchNumber?: number };
          if (job.targetId && payload.campaignId && typeof payload.afterTouchNumber === "number") {
            await scheduleNextFollowUp(db, job.targetId, payload.campaignId, payload.afterTouchNumber);
          }
          break;
        }
        case "discover_leads":
          if (job.targetId) await runLeadDiscoveryForCampaign(db, job.targetId);
          break;
        case "poll_replies":
          await pollInboundReplies(db);
          break;
        default:
          break;
      }
      await completeGrowthJob(db, job.id);
      succeeded += 1;
    } catch (err) {
      await failGrowthJob(db, job.id, err instanceof Error ? err.message : "Unknown error.");
      failed += 1;
      continue;
    }

    // Reschedule AFTER completing the job, never before. Found during
    // the Phase 2.5 controlled real-pipeline verification (see
    // docs/decisions/0048-growth-engine-evidence-grounded-qualification.md):
    // the original code enqueued the NEXT occurrence from inside the
    // switch-case, before `completeGrowthJob` ran -- at that moment the
    // currently-processing job's own row was still `status = 'claimed'`,
    // and `enqueueGrowthJobIfAbsent`'s dedup guard
    // (`hasPendingJobForTarget`, which matches on `status IN ('pending',
    // 'claimed')`) saw that very row as "already a pending/claimed job
    // for this target" and silently skipped the insert every single
    // time. Net effect in production: `build_campaign_queue` and
    // `discover_leads` could each only ever run ONCE per campaign, ever
    // -- confirmed directly against this environment's real data (one
    // `build_campaign_queue` row, `succeeded`, with no second row ever
    // created despite the code appearing to self-reschedule). Completing
    // the job first means its row is `succeeded` (not `pending`/
    // `claimed`) by the time the dedup check runs, so the real next
    // occurrence is correctly inserted. Wrapped in its own try/catch so
    // a reschedule failure is only ever logged, never allowed to flip an
    // already-`succeeded` job's status back via `failGrowthJob` (that
    // call has no WHERE-status guard).
    try {
      if (job.jobType === "build_campaign_queue" && job.targetId) {
        await enqueueGrowthJobIfAbsent(db, {
          jobType: "build_campaign_queue",
          targetType: "campaign",
          targetId: job.targetId,
          scheduledFor: new Date(Date.now() + 2 * 3600_000).toISOString(),
        });
      } else if (job.jobType === "discover_leads" && job.targetId) {
        await enqueueGrowthJobIfAbsent(db, {
          jobType: "discover_leads",
          targetType: "campaign",
          targetId: job.targetId,
          scheduledFor: new Date(Date.now() + 6 * 3600_000).toISOString(),
        });
      }
    } catch (err) {
      console.error(`Growth Engine: failed to reschedule the next "${job.jobType}" run for target "${job.targetId}":`, err);
    }
  }

  return { claimed: jobs.length, succeeded, failed };
}

export async function runGrowthQualifySweep(db: Queryable, workerId: string) {
  return processJobType(db, "qualify_lead", workerId);
}

export async function runGrowthVerifySweep(db: Queryable, workerId: string) {
  return processJobType(db, "verify_email", workerId);
}

export async function runGrowthQueueSweep(db: Queryable, workerId: string) {
  return processJobType(db, "build_campaign_queue", workerId);
}

export async function runGrowthDiscoverSweep(db: Queryable, workerId: string) {
  return processJobType(db, "discover_leads", workerId);
}

export async function runGrowthFollowUpSweep(db: Queryable, workerId: string) {
  return processJobType(db, "schedule_followup", workerId);
}

export async function runGrowthSendSweep(db: Queryable, workerId: string) {
  return processDueGrowthSends(db, workerId, BATCH_SIZE);
}

export async function runGrowthRepliesPoll(db: Queryable) {
  const results = await pollInboundReplies(db);
  return { polled: results.length, replies: results.filter((r) => r.kind === "reply").length, bounces: results.filter((r) => r.kind === "bounce").length };
}
