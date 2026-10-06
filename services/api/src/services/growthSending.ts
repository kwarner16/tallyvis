import type { Queryable } from "../db/pg/client";
import * as touchesRepo from "../repositories/growthTouches";
import * as leadsRepo from "../repositories/growthLeads";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import * as auditRepo from "../repositories/growthAuditLog";
import { evaluateOutboundEligibility } from "./growthEligibility";
import { sendGrowthOutboundEmail } from "../growthProviders/outboundSending";
import { enqueueGrowthJob } from "./growthJobs";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). The `send_touch` job
 * handler — invoked by a Vercel Cron route via `growthCron.ts`. This is
 * the ONLY place `sendGrowthOutboundEmail` is called. Protection against
 * a double-send, in order: (1) the job itself was claimed via
 * `FOR UPDATE SKIP LOCKED` so no two workers process the same job row;
 * (2) `evaluateOutboundEligibility` is re-run here, immediately before
 * sending, exactly as it was when the touch was queued -- state may have
 * changed since (a reply, a bounce, a kill-switch flip); (3)
 * `beginSendingGrowthTouch`'s conditional `UPDATE ... WHERE status =
 * 'claimed'` is the final backstop -- if that affects 0 rows, this
 * function aborts as a no-op without ever calling the provider.
 */

export async function sendClaimedGrowthTouch(db: Queryable, touchId: string, workerId: string): Promise<"sent" | "skipped" | "failed"> {
  const touch = await touchesRepo.getGrowthTouchById(db, touchId);
  if (!touch || touch.status !== "claimed" || touch.claimedBy !== workerId) return "skipped";

  const lead = await leadsRepo.getGrowthLeadById(db, touch.leadId);
  if (!lead) {
    await touchesRepo.cancelGrowthTouch(db, touch.id, "Lead no longer exists.");
    return "skipped";
  }

  const eligibility = await evaluateOutboundEligibility(db, {
    leadId: touch.leadId,
    campaignId: touch.campaignId,
    sendingAccountId: touch.sendingAccountId,
    touchNumber: touch.touchNumber,
  });
  if (!eligibility.eligible) {
    await touchesRepo.cancelGrowthTouch(db, touch.id, `No longer eligible at send time: ${eligibility.blockers.join(" ")}`);
    await auditRepo.recordGrowthAuditLogEntry(db, {
      eventType: "follow_up_canceled",
      targetType: "growth_touch",
      targetId: touch.id,
      details: { reason: eligibility.blockers },
    });
    return "skipped";
  }

  const beganSending = await touchesRepo.beginSendingGrowthTouch(db, touch.id);
  if (!beganSending) return "skipped"; // Already claimed/sent by a concurrent run -- the real idempotency backstop.

  const account = touch.sendingAccountId ? await sendersRepo.getGrowthSendingAccountById(db, touch.sendingAccountId) : undefined;
  if (!account) {
    await touchesRepo.markGrowthTouchFailed(db, touch.id, "No sending account assigned.", false);
    return "failed";
  }

  // Chains a follow-up into the SAME Gmail thread as the prior touch
  // (and references its Message-ID) — touch 1 always starts a brand
  // new thread. Extracted from the body's own footer rather than a
  // separate stored column; see growthQueueBuilder.ts/growthFollowUps.ts's
  // `createGrowthUnsubscribeToken` call site for where that footer line
  // is written.
  const priorTouch = touch.touchNumber > 1 ? await touchesRepo.getMostRecentSentTouchForLeadCampaign(db, touch.leadId, touch.campaignId) : undefined;
  const unsubscribeMatch = /Unsubscribe: (\S+)/.exec(touch.body ?? "");

  try {
    const result = await sendGrowthOutboundEmail(db, {
      sendingAccountId: account.id,
      fromEmail: account.email,
      to: lead.primaryContactEmail ?? "",
      subject: touch.subject ?? "",
      text: touch.body ?? "",
      messageIdHeader: touch.messageIdHeader ?? `<${touch.id}@mail.tallyvis-growth.internal>`,
      inReplyToMessageIdHeader: priorTouch?.messageIdHeader,
      providerThreadId: priorTouch?.providerThreadId,
      unsubscribeUrl: unsubscribeMatch?.[1],
    });
    await touchesRepo.markGrowthTouchSent(db, touch.id, result.providerMessageId, result.providerThreadId);
    await sendersRepo.incrementGrowthSendingAccountSendsToday(db, account.id, new Date().toISOString().slice(0, 10));
    await leadsRepo.updateGrowthLead(db, lead.id, { status: "contacted", lastContactedAt: new Date().toISOString() });
    await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "email_sent", targetType: "growth_touch", targetId: touch.id, details: { leadId: lead.id } });

    await enqueueGrowthJob(db, {
      jobType: "schedule_followup",
      targetType: "lead",
      targetId: lead.id,
      payload: { campaignId: touch.campaignId, afterTouchNumber: touch.touchNumber },
      scheduledFor: new Date(Date.now() + 60_000).toISOString(),
    });
    return "sent";
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown outbound send error.";
    await touchesRepo.markGrowthTouchFailed(db, touch.id, message, false);
    await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "email_sent", targetType: "growth_touch", targetId: touch.id, details: { leadId: lead.id, error: message, success: false } });
    return "failed";
  }
}

const STUCK_SENDING_TIMEOUT_MINUTES = 10;

/** Claims and sends a bounded batch — the function the `growth-send` cron route calls. */
export async function processDueGrowthSends(db: Queryable, workerId: string, batchSize: number): Promise<{ sent: number; skipped: number; failed: number }> {
  // Phase 2 (ADR 0047) safety net — see reclaimStuckSendingGrowthTouches's
  // own comment. Run first, every sweep, so a touch can never be
  // silently stuck forever or silently re-attempted.
  await touchesRepo.reclaimStuckSendingGrowthTouches(db, STUCK_SENDING_TIMEOUT_MINUTES);

  const claimed = await touchesRepo.claimDueGrowthTouches(db, workerId, batchSize);
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const touch of claimed) {
    const outcome = await sendClaimedGrowthTouch(db, touch.id, workerId);
    if (outcome === "sent") sent += 1;
    else if (outcome === "failed") failed += 1;
    else skipped += 1;
  }
  return { sent, skipped, failed };
}
