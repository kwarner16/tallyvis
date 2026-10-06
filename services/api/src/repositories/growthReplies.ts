import { makeId } from "../db/ids";
import { isUniqueViolation } from "../db/pg/client";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). Append-only reply
 * log — spec section 15. Provenance columns (`campaignId`/
 * `matchedTouchId`/`sendingAccountId`/`providerThreadId`/
 * `providerMessageId`) and idempotent-by-`providerMessageId` insertion
 * added in Phase 2 (ADR 0047) for the real Gmail reply-detection path —
 * all optional, so the Phase 1 manual-log path (which has none of
 * these) is completely unaffected.
 */

export interface GrowthReply {
  id: string;
  leadId: string;
  campaignId?: string;
  matchedTouchId?: string;
  sendingAccountId?: string;
  providerThreadId?: string;
  providerMessageId?: string;
  rawText: string;
  category: string;
  confidence?: number;
  classifiedBy: string;
  receivedAt: string;
  createdAt: string;
}

interface GrowthReplyRow {
  id: string;
  lead_id: string;
  campaign_id: string | null;
  matched_touch_id: string | null;
  sending_account_id: string | null;
  provider_thread_id: string | null;
  provider_message_id: string | null;
  raw_text: string;
  category: string;
  confidence: number | null;
  classified_by: string;
  received_at: string;
  created_at: string;
}

function toReply(row: GrowthReplyRow): GrowthReply {
  return {
    id: row.id,
    leadId: row.lead_id,
    campaignId: row.campaign_id ?? undefined,
    matchedTouchId: row.matched_touch_id ?? undefined,
    sendingAccountId: row.sending_account_id ?? undefined,
    providerThreadId: row.provider_thread_id ?? undefined,
    providerMessageId: row.provider_message_id ?? undefined,
    rawText: row.raw_text,
    category: row.category,
    confidence: row.confidence ?? undefined,
    classifiedBy: row.classified_by,
    receivedAt: row.received_at,
    createdAt: row.created_at,
  };
}

export interface RecordGrowthReplyInput {
  leadId: string;
  campaignId?: string;
  matchedTouchId?: string;
  sendingAccountId?: string;
  providerThreadId?: string;
  providerMessageId?: string;
  rawText: string;
  category: string;
  confidence?: number;
  classifiedBy?: string;
  receivedAt?: string;
}

export async function recordGrowthReply(db: Queryable, input: RecordGrowthReplyInput): Promise<GrowthReply> {
  const id = makeId("growthreply");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_replies (id, lead_id, campaign_id, matched_touch_id, sending_account_id, provider_thread_id, provider_message_id, raw_text, category, confidence, classified_by, received_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      id,
      input.leadId,
      input.campaignId ?? null,
      input.matchedTouchId ?? null,
      input.sendingAccountId ?? null,
      input.providerThreadId ?? null,
      input.providerMessageId ?? null,
      input.rawText,
      input.category,
      input.confidence ?? null,
      input.classifiedBy ?? "manual",
      input.receivedAt ?? now,
      now,
    ],
  );
  const result = await db.query<GrowthReplyRow>(`SELECT * FROM growth_replies WHERE id = $1`, [id]);
  return toReply(result.rows[0]!);
}

/**
 * Returns `undefined` (never throws) if a reply with this exact
 * `providerMessageId` was already recorded — the unique partial index
 * is the real guarantee; this makes "already ingested, do nothing" the
 * normal outcome when the same Gmail message is seen again on a later
 * poll. Requires `providerMessageId` (unlike the general
 * `recordGrowthReply` above, used by the Phase 1 manual-log path which
 * has none).
 */
export async function recordGrowthReplyIfAbsent(db: Queryable, input: RecordGrowthReplyInput & { providerMessageId: string }): Promise<GrowthReply | undefined> {
  try {
    return await recordGrowthReply(db, input);
  } catch (err) {
    if (isUniqueViolation(err)) return undefined;
    throw err;
  }
}

export async function listGrowthRepliesByLeadId(db: Queryable, leadId: string): Promise<GrowthReply[]> {
  const result = await db.query<GrowthReplyRow>(`SELECT * FROM growth_replies WHERE lead_id = $1 ORDER BY received_at DESC`, [leadId]);
  return result.rows.map(toReply);
}

export async function listAllGrowthReplies(db: Queryable, limit = 200): Promise<GrowthReply[]> {
  const result = await db.query<GrowthReplyRow>(`SELECT * FROM growth_replies ORDER BY received_at DESC LIMIT $1`, [limit]);
  return result.rows.map(toReply);
}

/** Every thread (keyed by providerThreadId) that already has at least one recorded reply — used to skip already-handled threads on the next poll. */
export async function listRepliedThreadIds(db: Queryable, sendingAccountId: string): Promise<Set<string>> {
  const result = await db.query<{ provider_thread_id: string }>(
    `SELECT DISTINCT provider_thread_id FROM growth_replies WHERE sending_account_id = $1 AND provider_thread_id IS NOT NULL`,
    [sendingAccountId],
  );
  return new Set(result.rows.map((r) => r.provider_thread_id));
}
