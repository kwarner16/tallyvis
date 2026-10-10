import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isGrowthReplyCategory, GROWTH_REPLY_UNSUBSCRIBE_CATEGORIES, type GrowthReplyCategory } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as repliesRepo from "../repositories/growthReplies";
import type { GrowthReply } from "../repositories/growthReplies";
import * as leadsRepo from "../repositories/growthLeads";
import * as touchesRepo from "../repositories/growthTouches";
import * as auditRepo from "../repositories/growthAuditLog";
import { suppressAfterBounceOrUnsubscribe } from "./growthSuppression";

export type { GrowthReply } from "../repositories/growthReplies";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). Spec section 15 —
 * when a reply is detected, STOP all automated messages immediately. No
 * inbound-reply provider is credentialed in this phase (see
 * `growthProviders/replyDetection.ts`), so this is Kyle manually logging
 * a reply he received; no automated substantive AI reply is ever sent.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export interface RecordGrowthReplyAdminInput {
  leadId: string;
  rawText: string;
  category: string;
}

export async function recordGrowthReplyAdmin(db: Queryable, session: AuthSession, input: RecordGrowthReplyAdminInput): Promise<GrowthReply> {
  await requireAdmin(db, session);
  if (!isGrowthReplyCategory(input.category)) throw new Error(`Unknown reply category "${input.category}".`);
  const lead = await leadsRepo.getGrowthLeadById(db, input.leadId);
  if (!lead) throw new Error(`Lead "${input.leadId}" not found.`);

  return db.transaction(async (tx) => {
    const reply = await repliesRepo.recordGrowthReply(tx, {
      leadId: input.leadId,
      rawText: input.rawText,
      category: input.category,
      classifiedBy: "manual",
    });

    const isUnsubscribe = (GROWTH_REPLY_UNSUBSCRIBE_CATEGORIES as readonly GrowthReplyCategory[]).includes(input.category as GrowthReplyCategory);
    await leadsRepo.setGrowthLeadStatus(tx, input.leadId, isUnsubscribe ? "unsubscribed" : "replied", { repliedAt: new Date().toISOString() });
    const canceled = await touchesRepo.cancelAllPendingGrowthTouchesForLead(tx, input.leadId, `Reply received (${input.category}).`);

    if (isUnsubscribe && lead.primaryContactEmail) {
      await suppressAfterBounceOrUnsubscribe(tx, lead.primaryContactEmail, "unsubscribe", "reply");
    }

    await auditRepo.recordGrowthAuditLogEntry(tx, {
      eventType: "reply_received",
      actorUserId: session.userId,
      targetType: "growth_lead",
      targetId: input.leadId,
      details: { category: input.category, canceledTouches: canceled },
    });

    return reply;
  });
}

export async function listGrowthRepliesAdmin(db: Queryable, session: AuthSession, limit = 200): Promise<GrowthReply[]> {
  await requireAdmin(db, session);
  return repliesRepo.listAllGrowthReplies(db, limit);
}
