import type { Queryable } from "../db/pg/client";
import { isGrowthLeadContactable } from "@tallyvis/config";
import * as leadsRepo from "../repositories/growthLeads";
import * as campaignsRepo from "../repositories/growthCampaigns";
import * as touchesRepo from "../repositories/growthTouches";
import * as auditRepo from "../repositories/growthAuditLog";
import { generateGrowthEmail } from "../growthProviders/emailGeneration";
import { createGrowthUnsubscribeToken } from "./growthUnsubscribe";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). The `schedule_followup`
 * job handler — runs once after each successful send (enqueued by
 * `growthSending.ts`). Drafts the NEXT touch per the campaign's
 * follow-up sequence; it never queues/sends it directly -- that only
 * happens through the normal `build_campaign_queue` sweep +
 * `evaluateOutboundEligibility`, so a reply/unsubscribe/bounce that
 * happened in the meantime is re-checked before anything goes out.
 * Never runs at all if the lead is no longer contactable (spec section
 * 14: "never continue automated follow-up after a reply/unsubscribe/
 * bounce/suppression/conversion").
 */

export async function scheduleNextFollowUp(db: Queryable, leadId: string, campaignId: string, afterTouchNumber: number): Promise<void> {
  const [lead, campaign] = await Promise.all([leadsRepo.getGrowthLeadById(db, leadId), campaignsRepo.getGrowthCampaignById(db, campaignId)]);
  if (!lead || !campaign) return;
  if (!isGrowthLeadContactable(lead.status)) {
    await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "follow_up_canceled", targetType: "growth_lead", targetId: lead.id, details: { reason: `status ${lead.status}` } });
    return;
  }

  const nextTouchNumber = afterTouchNumber + 1;
  if (nextTouchNumber > campaign.maxTouches) return;
  const step = campaign.followUpSequence.find((s) => s.touchNumber === nextTouchNumber);
  if (!step) return;

  const existing = await touchesRepo.listGrowthTouchesForLeadAndCampaign(db, leadId, campaignId);
  if (existing.some((t) => t.touchNumber === nextTouchNumber)) return; // idempotency guard against a duplicate schedule_followup job.

  const generated = generateGrowthEmail({
    leadType: campaign.leadType as "sales" | "creator",
    firstName: lead.firstName,
    companyName: lead.companyName,
    facts: lead.personalizationFacts,
    touchNumber: nextTouchNumber,
  });

  const unsubscribe = createGrowthUnsubscribeToken();
  const scheduledFor = new Date(Date.now() + step.offsetDays * 86_400_000).toISOString();
  await touchesRepo.createGrowthTouchIfAbsent(db, {
    leadId,
    campaignId,
    touchNumber: nextTouchNumber,
    subject: generated.subject,
    body: `${generated.body}\n\n--\nUnsubscribe: ${unsubscribe.url}`,
    personalizationFactsUsed: generated.factsUsed,
    unsubscribeTokenHash: unsubscribe.hash,
    scheduledFor,
  });
}
