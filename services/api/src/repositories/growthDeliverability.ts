import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/** Autonomous Growth Engine, Phase 1 (see docs/decisions/0044-autonomous-growth-engine.md). */

export interface GrowthDeliverabilityCheck {
  id: string;
  sendingAccountId: string;
  spfStatus: string;
  dkimStatus: string;
  dmarcStatus: string;
  fromDomainAligned: boolean;
  bounceRate?: number;
  complaintRate?: number;
  unsubscribeRate?: number;
  deliveryRate?: number;
  notes: string;
  checkedAt: string;
  checkedByUserId?: string;
}

interface GrowthDeliverabilityCheckRow {
  id: string;
  sending_account_id: string;
  spf_status: string;
  dkim_status: string;
  dmarc_status: string;
  from_domain_aligned: boolean;
  bounce_rate: number | null;
  complaint_rate: number | null;
  unsubscribe_rate: number | null;
  delivery_rate: number | null;
  notes: string;
  checked_at: string;
  checked_by_user_id: string | null;
}

function toCheck(row: GrowthDeliverabilityCheckRow): GrowthDeliverabilityCheck {
  return {
    id: row.id,
    sendingAccountId: row.sending_account_id,
    spfStatus: row.spf_status,
    dkimStatus: row.dkim_status,
    dmarcStatus: row.dmarc_status,
    fromDomainAligned: row.from_domain_aligned,
    bounceRate: row.bounce_rate ?? undefined,
    complaintRate: row.complaint_rate ?? undefined,
    unsubscribeRate: row.unsubscribe_rate ?? undefined,
    deliveryRate: row.delivery_rate ?? undefined,
    notes: row.notes,
    checkedAt: row.checked_at,
    checkedByUserId: row.checked_by_user_id ?? undefined,
  };
}

export interface RecordGrowthDeliverabilityCheckInput {
  sendingAccountId: string;
  spfStatus: string;
  dkimStatus: string;
  dmarcStatus: string;
  fromDomainAligned: boolean;
  bounceRate?: number;
  complaintRate?: number;
  unsubscribeRate?: number;
  deliveryRate?: number;
  notes?: string;
  checkedByUserId: string;
}

export async function recordGrowthDeliverabilityCheck(db: Queryable, input: RecordGrowthDeliverabilityCheckInput): Promise<GrowthDeliverabilityCheck> {
  const id = makeId("growthdeliverabilitycheck");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_deliverability_checks
       (id, sending_account_id, spf_status, dkim_status, dmarc_status, from_domain_aligned, bounce_rate, complaint_rate, unsubscribe_rate, delivery_rate, notes, checked_at, checked_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      id,
      input.sendingAccountId,
      input.spfStatus,
      input.dkimStatus,
      input.dmarcStatus,
      input.fromDomainAligned,
      input.bounceRate ?? null,
      input.complaintRate ?? null,
      input.unsubscribeRate ?? null,
      input.deliveryRate ?? null,
      input.notes ?? "",
      now,
      input.checkedByUserId,
    ],
  );
  const result = await db.query<GrowthDeliverabilityCheckRow>(`SELECT * FROM growth_deliverability_checks WHERE id = $1`, [id]);
  return toCheck(result.rows[0]!);
}

export async function getLatestGrowthDeliverabilityCheck(db: Queryable, sendingAccountId: string): Promise<GrowthDeliverabilityCheck | undefined> {
  const result = await db.query<GrowthDeliverabilityCheckRow>(
    `SELECT * FROM growth_deliverability_checks WHERE sending_account_id = $1 ORDER BY checked_at DESC LIMIT 1`,
    [sendingAccountId],
  );
  const row = result.rows[0];
  return row ? toCheck(row) : undefined;
}

export async function listGrowthDeliverabilityChecks(db: Queryable, sendingAccountId: string): Promise<GrowthDeliverabilityCheck[]> {
  const result = await db.query<GrowthDeliverabilityCheckRow>(
    `SELECT * FROM growth_deliverability_checks WHERE sending_account_id = $1 ORDER BY checked_at DESC`,
    [sendingAccountId],
  );
  return result.rows.map(toCheck);
}
