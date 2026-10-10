import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/** Autonomous Growth Engine, Phase 1 (see docs/decisions/0044-autonomous-growth-engine.md). The real admin audit-log table this codebase previously had none of (spec section 27). */

export interface GrowthAuditLogEntry {
  id: string;
  eventType: string;
  actorUserId?: string;
  targetType: string;
  targetId?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

interface GrowthAuditLogRow {
  id: string;
  event_type: string;
  actor_user_id: string | null;
  target_type: string;
  target_id: string | null;
  details_json: string;
  created_at: string;
}

function toEntry(row: GrowthAuditLogRow): GrowthAuditLogEntry {
  return {
    id: row.id,
    eventType: row.event_type,
    actorUserId: row.actor_user_id ?? undefined,
    targetType: row.target_type,
    targetId: row.target_id ?? undefined,
    details: JSON.parse(row.details_json) as Record<string, unknown>,
    createdAt: row.created_at,
  };
}

export interface RecordGrowthAuditLogInput {
  eventType: string;
  actorUserId?: string;
  targetType: string;
  targetId?: string;
  details?: Record<string, unknown>;
}

export async function recordGrowthAuditLogEntry(db: Queryable, input: RecordGrowthAuditLogInput): Promise<GrowthAuditLogEntry> {
  const id = makeId("growthaudit");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_audit_log (id, event_type, actor_user_id, target_type, target_id, details_json, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, input.eventType, input.actorUserId ?? null, input.targetType, input.targetId ?? null, JSON.stringify(input.details ?? {}), now],
  );
  const result = await db.query<GrowthAuditLogRow>(`SELECT * FROM growth_audit_log WHERE id = $1`, [id]);
  return toEntry(result.rows[0]!);
}

export async function listRecentGrowthAuditLogEntries(db: Queryable, limit = 200): Promise<GrowthAuditLogEntry[]> {
  const result = await db.query<GrowthAuditLogRow>(`SELECT * FROM growth_audit_log ORDER BY created_at DESC LIMIT $1`, [limit]);
  return result.rows.map(toEntry);
}
