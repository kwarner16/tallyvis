import { makeId } from "../db/ids";
import { isUniqueViolation } from "../db/pg/client";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). A `growth_touches`
 * row IS the email queue entry AND the send-history record — its
 * lifecycle (drafted -> queued -> claimed -> sending -> sent/bounced/
 * failed/canceled) is the queue state. `(lead_id, campaign_id,
 * touch_number)` is the stable outbound-message identity (adjustment #3).
 */

export interface GrowthTouch {
  id: string;
  leadId: string;
  campaignId: string;
  sendingAccountId?: string;
  touchNumber: number;
  channel: string;
  subject?: string;
  body?: string;
  personalizationFactsUsed: string[];
  unsubscribeTokenHash?: string;
  status: string;
  scheduledFor?: string;
  claimedBy?: string;
  claimedAt?: string;
  sentAt?: string;
  providerMessageId?: string;
  /** Phase 2 (ADR 0045) — Gmail conversation id, set once known (either passed in at creation to continue a prior touch's thread, or filled in after send for touch 1). */
  providerThreadId?: string;
  /** Phase 2 (ADR 0045) — our own deterministic RFC 2822 Message-ID, computed from this row's own id at creation time, before any send. Used for In-Reply-To/References chaining and crash reconciliation. */
  messageIdHeader?: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthTouchRow {
  id: string;
  lead_id: string;
  campaign_id: string;
  sending_account_id: string | null;
  touch_number: number;
  channel: string;
  subject: string | null;
  body: string | null;
  personalization_facts_used_json: string;
  unsubscribe_token_hash: string | null;
  status: string;
  scheduled_for: string | null;
  claimed_by: string | null;
  claimed_at: string | null;
  sent_at: string | null;
  provider_message_id: string | null;
  provider_thread_id: string | null;
  message_id_header: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function toGrowthTouch(row: GrowthTouchRow): GrowthTouch {
  return {
    id: row.id,
    leadId: row.lead_id,
    campaignId: row.campaign_id,
    sendingAccountId: row.sending_account_id ?? undefined,
    touchNumber: row.touch_number,
    channel: row.channel,
    subject: row.subject ?? undefined,
    body: row.body ?? undefined,
    personalizationFactsUsed: JSON.parse(row.personalization_facts_used_json) as string[],
    unsubscribeTokenHash: row.unsubscribe_token_hash ?? undefined,
    status: row.status,
    scheduledFor: row.scheduled_for ?? undefined,
    claimedBy: row.claimed_by ?? undefined,
    claimedAt: row.claimed_at ?? undefined,
    sentAt: row.sent_at ?? undefined,
    providerMessageId: row.provider_message_id ?? undefined,
    providerThreadId: row.provider_thread_id ?? undefined,
    messageIdHeader: row.message_id_header ?? undefined,
    attempts: row.attempts,
    lastError: row.last_error ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateGrowthTouchInput {
  leadId: string;
  campaignId: string;
  touchNumber: number;
  subject?: string;
  body?: string;
  personalizationFactsUsed?: string[];
  scheduledFor?: string;
  /** SHA-256 hash of this email's own unsubscribe link token — see services/growthUnsubscribe.ts. */
  unsubscribeTokenHash?: string;
  /** Phase 2 (ADR 0045) — set only when this touch should continue a prior touch's Gmail thread (a follow-up); omitted for touch 1, which gets its own new thread once sent. */
  providerThreadId?: string;
}

/**
 * Returns `undefined` (never throws) if a touch for this
 * (leadId, campaignId, touchNumber) already exists — the unique
 * constraint is the real guarantee; this just makes "already queued,
 * do nothing" the normal, expected outcome for a queue-builder sweep
 * that runs more than once.
 *
 * `message_id_header` (Phase 2, ADR 0045) is always computed
 * deterministically from this row's own freshly-generated id, BEFORE
 * the row is inserted — so it's available to build the RFC 2822
 * message (and to chain a later touch's In-Reply-To/References to it)
 * well before any send is attempted, with no separate write needed.
 */
export async function createGrowthTouchIfAbsent(db: Queryable, input: CreateGrowthTouchInput): Promise<GrowthTouch | undefined> {
  const id = makeId("growthtouch");
  const now = new Date().toISOString();
  const messageIdHeader = `<${id}@mail.tallyvis-growth.internal>`;
  try {
    await db.query(
      `INSERT INTO growth_touches (id, lead_id, campaign_id, touch_number, subject, body, personalization_facts_used_json, unsubscribe_token_hash, message_id_header, provider_thread_id, status, scheduled_for, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'drafted', $11, $12, $12)`,
      [
        id,
        input.leadId,
        input.campaignId,
        input.touchNumber,
        input.subject ?? null,
        input.body ?? null,
        JSON.stringify(input.personalizationFactsUsed ?? []),
        input.unsubscribeTokenHash ?? null,
        messageIdHeader,
        input.providerThreadId ?? null,
        input.scheduledFor ?? null,
        now,
      ],
    );
  } catch (err) {
    if (isUniqueViolation(err)) return undefined;
    throw err;
  }
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE id = $1`, [id]);
  return toGrowthTouch(result.rows[0]!);
}

export async function getGrowthTouchById(db: Queryable, id: string): Promise<GrowthTouch | undefined> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toGrowthTouch(row) : undefined;
}

export async function listGrowthTouchesByLeadId(db: Queryable, leadId: string): Promise<GrowthTouch[]> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE lead_id = $1 ORDER BY touch_number ASC`, [leadId]);
  return result.rows.map(toGrowthTouch);
}

export async function countGrowthTouchesByLeadId(db: Queryable, leadId: string): Promise<number> {
  const result = await db.query<{ count: string }>(`SELECT count(*) AS count FROM growth_touches WHERE lead_id = $1`, [leadId]);
  return Number(result.rows[0]?.count ?? 0);
}

export async function listGrowthTouchesByStatus(db: Queryable, status: string, limit = 200): Promise<GrowthTouch[]> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE status = $1 ORDER BY created_at ASC LIMIT $2`, [status, limit]);
  return result.rows.map(toGrowthTouch);
}

/** Drafted (not-yet-queued) touches for one campaign that are due to be considered now — covers BOTH a fresh touch #1 and a later follow-up touch drafted by `growthFollowUps.ts`'s `scheduleNextFollowUp`. */
export async function listDraftedTouchesDueForCampaign(db: Queryable, campaignId: string, nowIso: string, limit = 100): Promise<GrowthTouch[]> {
  const result = await db.query<GrowthTouchRow>(
    `SELECT * FROM growth_touches WHERE campaign_id = $1 AND status = 'drafted' AND (scheduled_for IS NULL OR scheduled_for <= $2) ORDER BY scheduled_for ASC NULLS FIRST LIMIT $3`,
    [campaignId, nowIso, limit],
  );
  return result.rows.map(toGrowthTouch);
}

/** Auto-promotion drafted -> queued (ADR 0044's autonomous-mode gate) — only ever called after `evaluateOutboundEligibility` passes. */
export async function promoteGrowthTouchToQueued(db: Queryable, id: string, sendingAccountId: string, scheduledFor: string): Promise<GrowthTouch | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_touches SET status = 'queued', sending_account_id = $1, scheduled_for = $2, updated_at = $3 WHERE id = $4 AND status = 'drafted'`,
    [sendingAccountId, scheduledFor, now, id],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthTouchById(db, id);
}

/**
 * Claims a bounded batch of due `queued` touches for sending —
 * `FOR UPDATE SKIP LOCKED` so two concurrent send jobs can never claim
 * the same row (adjustment #1/#3). Mirrors `growth_jobs`'s own claim
 * query shape.
 */
export async function claimDueGrowthTouches(db: Queryable, workerId: string, limit: number): Promise<GrowthTouch[]> {
  const now = new Date().toISOString();
  const result = await db.query<GrowthTouchRow>(
    `UPDATE growth_touches SET status = 'claimed', claimed_by = $1, claimed_at = $2, updated_at = $2
     WHERE id IN (
       SELECT id FROM growth_touches
       WHERE status = 'queued' AND (scheduled_for IS NULL OR scheduled_for <= $2)
       ORDER BY scheduled_for ASC NULLS FIRST
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [workerId, now, limit],
  );
  return result.rows.map(toGrowthTouch);
}

/**
 * The conditional transition immediately before the provider actually
 * sends (adjustment #3's second layer of protection) — if this affects 0
 * rows (already sent/failed/canceled by a concurrent run), the caller
 * must treat it as a no-op and never call the provider.
 */
export async function beginSendingGrowthTouch(db: Queryable, id: string): Promise<boolean> {
  const now = new Date().toISOString();
  const result = await db.query(`UPDATE growth_touches SET status = 'sending', attempts = attempts + 1, updated_at = $1 WHERE id = $2 AND status = 'claimed'`, [
    now,
    id,
  ]);
  return (result.rowCount ?? 0) > 0;
}

export async function markGrowthTouchSent(
  db: Queryable,
  id: string,
  providerMessageId: string | undefined,
  providerThreadId?: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db.query(
    `UPDATE growth_touches SET status = 'sent', sent_at = $1, provider_message_id = $2, provider_thread_id = COALESCE($3, provider_thread_id), updated_at = $1 WHERE id = $4`,
    [now, providerMessageId ?? null, providerThreadId ?? null, id],
  );
}

/**
 * Phase 2 (ADR 0045) safety net — a touch that has been sitting in
 * `sending` for too long means the process crashed between Gmail
 * accepting the message and this app recording that fact (or a real
 * provider error that never threw). Moves it to `failed` with a clear
 * error for manual review rather than leaving it silently stuck
 * forever (unclaimable, since `beginSendingGrowthTouch`'s conditional
 * transition already moved it OUT of 'claimed') or, worse, letting a
 * careless future change re-attempt and risk a duplicate send.
 */
export async function reclaimStuckSendingGrowthTouches(db: Queryable, olderThanMinutes: number): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
  const result = await db.query(
    `UPDATE growth_touches SET status = 'failed', last_error = 'Stuck in sending status past the reconciliation timeout — needs manual review (see provider_message_id/message_id_header to check Gmail directly).', updated_at = $1
     WHERE status = 'sending' AND updated_at < $2`,
    [new Date().toISOString(), cutoff],
  );
  return result.rowCount ?? 0;
}

/** Looked up by growthFollowUps.ts to chain a later touch's thread/In-Reply-To to the prior one. */
export async function getMostRecentSentTouchForLeadCampaign(db: Queryable, leadId: string, campaignId: string): Promise<GrowthTouch | undefined> {
  const result = await db.query<GrowthTouchRow>(
    `SELECT * FROM growth_touches WHERE lead_id = $1 AND campaign_id = $2 AND status IN ('sent', 'delivered') ORDER BY touch_number DESC LIMIT 1`,
    [leadId, campaignId],
  );
  const row = result.rows[0];
  return row ? toGrowthTouch(row) : undefined;
}

export async function findGrowthTouchByMessageIdHeader(db: Queryable, messageIdHeader: string): Promise<GrowthTouch | undefined> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE message_id_header = $1`, [messageIdHeader]);
  const row = result.rows[0];
  return row ? toGrowthTouch(row) : undefined;
}

/** Every distinct sent-thread for an account needing a reply-poll check — one row per thread, the touch being the most recent one in it. */
export async function listSentTouchesWithThreadsForAccount(db: Queryable, sendingAccountId: string, sinceIso: string): Promise<GrowthTouch[]> {
  const result = await db.query<GrowthTouchRow>(
    `SELECT DISTINCT ON (provider_thread_id) * FROM growth_touches
     WHERE sending_account_id = $1 AND provider_thread_id IS NOT NULL AND status IN ('sent', 'delivered') AND sent_at >= $2
     ORDER BY provider_thread_id, touch_number DESC`,
    [sendingAccountId, sinceIso],
  );
  return result.rows.map(toGrowthTouch);
}

export async function markGrowthTouchFailed(db: Queryable, id: string, error: string, requeue: boolean): Promise<void> {
  const now = new Date().toISOString();
  await db.query(`UPDATE growth_touches SET status = $1, last_error = $2, updated_at = $3 WHERE id = $4`, [
    requeue ? "queued" : "failed",
    error,
    now,
    id,
  ]);
}

export async function cancelGrowthTouch(db: Queryable, id: string, reason: string): Promise<void> {
  const now = new Date().toISOString();
  await db.query(`UPDATE growth_touches SET status = 'canceled', last_error = $1, updated_at = $2 WHERE id = $3 AND status IN ('drafted', 'queued', 'claimed')`, [
    reason,
    now,
    id,
  ]);
}

/** Cancels every not-yet-sent touch for a lead — the "stop all automated messages" primitive (spec section 15 / section 16). */
export async function cancelAllPendingGrowthTouchesForLead(db: Queryable, leadId: string, reason: string): Promise<number> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_touches SET status = 'canceled', last_error = $1, updated_at = $2 WHERE lead_id = $3 AND status IN ('drafted', 'queued', 'claimed')`,
    [reason, now, leadId],
  );
  return result.rowCount ?? 0;
}

export async function markGrowthTouchBounced(db: Queryable, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.query(`UPDATE growth_touches SET status = 'bounced', updated_at = $1 WHERE id = $2`, [now, id]);
}

export async function setGrowthTouchUnsubscribeTokenHash(db: Queryable, id: string, tokenHash: string): Promise<void> {
  await db.query(`UPDATE growth_touches SET unsubscribe_token_hash = $1 WHERE id = $2`, [tokenHash, id]);
}

export async function findGrowthTouchByUnsubscribeTokenHash(db: Queryable, tokenHash: string): Promise<GrowthTouch | undefined> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE unsubscribe_token_hash = $1`, [tokenHash]);
  const row = result.rows[0];
  return row ? toGrowthTouch(row) : undefined;
}

export async function countSentGrowthTouchesForAccountToday(db: Queryable, sendingAccountId: string, sinceIso: string): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*) AS count FROM growth_touches WHERE sending_account_id = $1 AND status IN ('sending','sent','delivered') AND sent_at >= $2`,
    [sendingAccountId, sinceIso],
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function countSentGrowthTouchesForCampaignToday(db: Queryable, campaignId: string, sinceIso: string): Promise<number> {
  const result = await db.query<{ count: string }>(
    `SELECT count(*) AS count FROM growth_touches WHERE campaign_id = $1 AND status IN ('sending','sent','delivered') AND sent_at >= $2`,
    [campaignId, sinceIso],
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function listGrowthTouchesForLeadAndCampaign(db: Queryable, leadId: string, campaignId: string): Promise<GrowthTouch[]> {
  const result = await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE lead_id = $1 AND campaign_id = $2 ORDER BY touch_number ASC`, [
    leadId,
    campaignId,
  ]);
  return result.rows.map(toGrowthTouch);
}

export async function listAllGrowthTouches(db: Queryable, sinceIso?: string): Promise<GrowthTouch[]> {
  const result = sinceIso
    ? await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches WHERE created_at >= $1`, [sinceIso])
    : await db.query<GrowthTouchRow>(`SELECT * FROM growth_touches`);
  return result.rows.map(toGrowthTouch);
}
