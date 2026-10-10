import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { GROWTH_AUTONOMOUS_ROLLOUT_MODES, rolloutModeRank, type GrowthRolloutMode } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as leadsRepo from "../repositories/growthLeads";
import * as campaignsRepo from "../repositories/growthCampaigns";
import * as touchesRepo from "../repositories/growthTouches";
import type { GrowthCampaign } from "../repositories/growthCampaigns";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import * as auditRepo from "../repositories/growthAuditLog";
import { generateGrowthEmail } from "../growthProviders/emailGeneration";
import { evaluateOutboundEligibility } from "./growthEligibility";
import { getGrowthSettingsInternal } from "./growthSettings";
import { createGrowthUnsubscribeToken } from "./growthUnsubscribe";
import { sendClaimedGrowthTouch } from "./growthSending";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). The `build_campaign_queue`
 * job handler — invoked by a Vercel Cron route via `growthCron.ts`, never
 * called directly from a request. For every qualified, uncontacted
 * candidate lead this creates a `drafted` touch #1 (never auto-sent); it
 * also sweeps any already-drafted LATER touch (a follow-up drafted by
 * `growthFollowUps.ts`) that's now due. Only in `limited_autonomous`/
 * `normal` rollout mode does it additionally promote a drafted touch to
 * `queued`, and only after `evaluateOutboundEligibility` passes — the
 * single authoritative gate (adjustment #2), never duplicated here.
 */

const CANDIDATE_BATCH_SIZE = 50;

async function tryPromoteTouch(
  db: Queryable,
  campaign: GrowthCampaign,
  leadId: string,
  touchId: string,
  touchNumber: number,
): Promise<boolean> {
  for (const sendingAccountId of campaign.senderPool) {
    const account = await sendersRepo.getGrowthSendingAccountById(db, sendingAccountId);
    if (!account) continue;
    const eligibility = await evaluateOutboundEligibility(db, { leadId, campaignId: campaign.id, sendingAccountId, touchNumber });
    if (!eligibility.eligible) continue;
    const scheduledFor = new Date().toISOString();
    const result = await touchesRepo.promoteGrowthTouchToQueued(db, touchId, sendingAccountId, scheduledFor);
    if (result) {
      await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "email_queued", targetType: "growth_touch", targetId: touchId, details: { leadId, sendingAccountId } });
      return true;
    }
  }
  return false;
}

export async function buildCampaignQueue(db: Queryable, campaignId: string): Promise<{ drafted: number; queued: number }> {
  const campaign = await campaignsRepo.getGrowthCampaignById(db, campaignId);
  if (!campaign || !campaign.active) return { drafted: 0, queued: 0 };

  const settings = await getGrowthSettingsInternal(db);
  const effectiveMode = (
    rolloutModeRank(settings.rolloutMode as GrowthRolloutMode) < rolloutModeRank(campaign.rolloutMode as GrowthRolloutMode)
      ? settings.rolloutMode
      : campaign.rolloutMode
  ) as GrowthRolloutMode;
  const mayAutoPromote = (GROWTH_AUTONOMOUS_ROLLOUT_MODES as readonly GrowthRolloutMode[]).includes(effectiveMode);

  let drafted = 0;
  let queued = 0;

  // Pass 1: draft touch #1 for new qualified candidates.
  const candidates = await leadsRepo.listCandidateLeadsForCampaign(db, campaignId, campaign.leadType, CANDIDATE_BATCH_SIZE);
  for (const lead of candidates) {
    const existing = await touchesRepo.listGrowthTouchesForLeadAndCampaign(db, lead.id, campaign.id);
    if (existing.length > 0) continue; // already drafted/queued/sent for this campaign -- nothing to do this sweep.

    const generated = generateGrowthEmail({
      leadType: campaign.leadType as "sales" | "creator",
      firstName: lead.firstName,
      companyName: lead.companyName,
      facts: lead.personalizationFacts,
      touchNumber: 1,
    });
    const unsubscribe = createGrowthUnsubscribeToken();

    const touch = await touchesRepo.createGrowthTouchIfAbsent(db, {
      leadId: lead.id,
      campaignId: campaign.id,
      touchNumber: 1,
      subject: generated.subject,
      body: `${generated.body}\n\n--\nUnsubscribe: ${unsubscribe.url}`,
      personalizationFactsUsed: generated.factsUsed,
      unsubscribeTokenHash: unsubscribe.hash,
    });
    if (!touch) continue;
    drafted += 1;
    await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "email_generated", targetType: "growth_touch", targetId: touch.id, details: { leadId: lead.id } });

    if (mayAutoPromote && campaign.senderPool.length > 0 && (await tryPromoteTouch(db, campaign, lead.id, touch.id, 1))) {
      queued += 1;
    }
  }

  // Pass 2: promote already-drafted LATER touches (follow-ups) that are now due.
  if (mayAutoPromote && campaign.senderPool.length > 0) {
    const dueDrafts = await touchesRepo.listDraftedTouchesDueForCampaign(db, campaign.id, new Date().toISOString());
    for (const draft of dueDrafts) {
      if (await tryPromoteTouch(db, campaign, draft.leadId, draft.id, draft.touchNumber)) queued += 1;
    }
  }

  return { drafted, queued };
}

/** Admin view of the Email Queue — a touch's status IS its queue state (see growthTouches.ts's own comment). */
export async function listGrowthQueueAdmin(db: Queryable, session: AuthSession, status: string): Promise<touchesRepo.GrowthTouch[]> {
  if (!(await isAdminSession(db, session))) throw new Error("Admin access required.");
  return touchesRepo.listGrowthTouchesByStatus(db, status);
}

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md) — the
 * Approval-mode workflow genuinely missing from Phase 1: nothing could
 * previously promote a `drafted` touch except the autonomous-mode
 * auto-promotion in `buildCampaignQueue` above, so there was no way to
 * ever send anything while in `approval` mode. Re-runs the SAME
 * `evaluateOutboundEligibility` gate everything else uses (which
 * already refuses outright while the effective rollout mode is
 * `shadow` — this function has no separate mode check of its own,
 * because that one check is the only place that logic is allowed to
 * live), promotes the touch to `queued` with the admin-chosen sending
 * account, then immediately claims and sends it rather than waiting
 * for the next `growth-send` cron sweep.
 */
export async function approveAndSendGrowthTouchAdmin(db: Queryable, session: AuthSession, touchId: string, sendingAccountId: string): Promise<void> {
  if (!(await isAdminSession(db, session))) throw new Error("Admin access required.");

  const touch = await touchesRepo.getGrowthTouchById(db, touchId);
  if (!touch) throw new Error(`Touch "${touchId}" not found.`);
  if (touch.status !== "drafted") throw new Error(`Touch "${touchId}" is not in drafted status (currently "${touch.status}").`);

  const eligibility = await evaluateOutboundEligibility(db, { leadId: touch.leadId, campaignId: touch.campaignId, sendingAccountId, touchNumber: touch.touchNumber });
  if (!eligibility.eligible) {
    throw new Error(`This touch is not currently eligible to send: ${eligibility.blockers.join(" ")}`);
  }

  const promoted = await touchesRepo.promoteGrowthTouchToQueued(db, touchId, sendingAccountId, new Date().toISOString());
  if (!promoted) throw new Error("Could not queue this touch — it may have already been processed.");
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "email_queued",
    actorUserId: session.userId,
    targetType: "growth_touch",
    targetId: touchId,
    details: { leadId: touch.leadId, sendingAccountId, approvedManually: true },
  });

  const workerId = `admin-approve-${session.userId}-${Date.now()}`;
  const claimed = await touchesRepo.claimDueGrowthTouches(db, workerId, 1);
  const claimedThisTouch = claimed.find((t) => t.id === touchId);
  if (claimedThisTouch) {
    const outcome = await sendClaimedGrowthTouch(db, touchId, workerId);
    if (outcome === "failed") throw new Error("Approved and queued, but the send attempt failed — check the Queue page for the error.");
  }
  // If claimDueGrowthTouches didn't happen to pick up THIS touch (e.g.
  // it raced with a concurrent cron sweep that claimed it first), it's
  // still correctly queued and will be sent on the very next sweep —
  // never silently lost, never double-sent.
}
