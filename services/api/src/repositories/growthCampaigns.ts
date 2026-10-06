import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/** Autonomous Growth Engine, Phase 1 (see docs/decisions/0046-autonomous-growth-engine.md). */

export interface FollowUpStep {
  touchNumber: number;
  offsetDays: number;
}

export interface GrowthCampaign {
  id: string;
  name: string;
  leadType: string;
  active: boolean;
  rolloutMode: string;
  qualificationThreshold: number;
  senderPool: string[];
  dailyCap: number;
  perSenderCap: number;
  allowedDays: number[];
  sendWindowStart: string;
  sendWindowEnd: string;
  timezoneStrategy: string;
  followUpSequence: FollowUpStep[];
  maxTouches: number;
  minDaysBetweenTouches: number;
  /** Phase 2 (ADR 0047) — Hunter Discover search criteria. Undefined means discovery is not configured for this campaign. */
  discoveryQuery?: string;
  discoveryLocation?: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthCampaignRow {
  id: string;
  name: string;
  lead_type: string;
  active: boolean;
  rollout_mode: string;
  qualification_threshold: number;
  sender_pool_json: string;
  daily_cap: number;
  per_sender_cap: number;
  allowed_days_json: string;
  send_window_start: string;
  send_window_end: string;
  timezone_strategy: string;
  follow_up_sequence_json: string;
  max_touches: number;
  min_days_between_touches: number;
  discovery_query: string | null;
  discovery_location: string | null;
  created_at: string;
  updated_at: string;
}

function toGrowthCampaign(row: GrowthCampaignRow): GrowthCampaign {
  return {
    id: row.id,
    name: row.name,
    leadType: row.lead_type,
    active: row.active,
    rolloutMode: row.rollout_mode,
    qualificationThreshold: row.qualification_threshold,
    senderPool: JSON.parse(row.sender_pool_json) as string[],
    dailyCap: row.daily_cap,
    perSenderCap: row.per_sender_cap,
    allowedDays: JSON.parse(row.allowed_days_json) as number[],
    sendWindowStart: row.send_window_start,
    sendWindowEnd: row.send_window_end,
    timezoneStrategy: row.timezone_strategy,
    followUpSequence: JSON.parse(row.follow_up_sequence_json) as FollowUpStep[],
    maxTouches: row.max_touches,
    minDaysBetweenTouches: row.min_days_between_touches,
    discoveryQuery: row.discovery_query ?? undefined,
    discoveryLocation: row.discovery_location ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateGrowthCampaignInput {
  name: string;
  leadType: string;
  qualificationThreshold?: number;
  senderPool?: string[];
  dailyCap?: number;
  perSenderCap?: number;
  allowedDays?: number[];
  sendWindowStart?: string;
  sendWindowEnd?: string;
  timezoneStrategy?: string;
  followUpSequence?: FollowUpStep[];
  maxTouches?: number;
  minDaysBetweenTouches?: number;
}

export async function createGrowthCampaign(db: Queryable, input: CreateGrowthCampaignInput): Promise<GrowthCampaign> {
  const id = makeId("growthcampaign");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_campaigns
       (id, name, lead_type, active, rollout_mode, qualification_threshold, sender_pool_json, daily_cap, per_sender_cap,
        allowed_days_json, send_window_start, send_window_end, timezone_strategy, follow_up_sequence_json, max_touches,
        min_days_between_touches, created_at, updated_at)
     VALUES ($1, $2, $3, FALSE, 'shadow', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)`,
    [
      id,
      input.name,
      input.leadType,
      input.qualificationThreshold ?? 65,
      JSON.stringify(input.senderPool ?? []),
      input.dailyCap ?? 10,
      input.perSenderCap ?? 10,
      JSON.stringify(input.allowedDays ?? [1, 2, 3, 4, 5]),
      input.sendWindowStart ?? "09:00",
      input.sendWindowEnd ?? "17:00",
      input.timezoneStrategy ?? "sender",
      JSON.stringify(input.followUpSequence ?? [{ touchNumber: 1, offsetDays: 0 }, { touchNumber: 2, offsetDays: 4 }, { touchNumber: 3, offsetDays: 11 }]),
      input.maxTouches ?? 3,
      input.minDaysBetweenTouches ?? 3,
      now,
    ],
  );
  const result = await db.query<GrowthCampaignRow>(`SELECT * FROM growth_campaigns WHERE id = $1`, [id]);
  return toGrowthCampaign(result.rows[0]!);
}

export async function getGrowthCampaignById(db: Queryable, id: string): Promise<GrowthCampaign | undefined> {
  const result = await db.query<GrowthCampaignRow>(`SELECT * FROM growth_campaigns WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toGrowthCampaign(row) : undefined;
}

export async function listGrowthCampaigns(db: Queryable): Promise<GrowthCampaign[]> {
  const result = await db.query<GrowthCampaignRow>(`SELECT * FROM growth_campaigns ORDER BY created_at DESC`);
  return result.rows.map(toGrowthCampaign);
}

export async function listActiveGrowthCampaigns(db: Queryable): Promise<GrowthCampaign[]> {
  const result = await db.query<GrowthCampaignRow>(`SELECT * FROM growth_campaigns WHERE active = TRUE ORDER BY created_at ASC`);
  return result.rows.map(toGrowthCampaign);
}

export interface UpdateGrowthCampaignInput {
  name?: string;
  qualificationThreshold?: number;
  senderPool?: string[];
  dailyCap?: number;
  perSenderCap?: number;
  allowedDays?: number[];
  sendWindowStart?: string;
  sendWindowEnd?: string;
  timezoneStrategy?: string;
  followUpSequence?: FollowUpStep[];
  maxTouches?: number;
  minDaysBetweenTouches?: number;
  discoveryQuery?: string | null;
  discoveryLocation?: string | null;
}

export async function updateGrowthCampaign(db: Queryable, id: string, input: UpdateGrowthCampaignInput): Promise<GrowthCampaign | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_campaigns SET
       name = COALESCE($1, name),
       qualification_threshold = COALESCE($2, qualification_threshold),
       sender_pool_json = COALESCE($3, sender_pool_json),
       daily_cap = COALESCE($4, daily_cap),
       per_sender_cap = COALESCE($5, per_sender_cap),
       allowed_days_json = COALESCE($6, allowed_days_json),
       send_window_start = COALESCE($7, send_window_start),
       send_window_end = COALESCE($8, send_window_end),
       timezone_strategy = COALESCE($9, timezone_strategy),
       follow_up_sequence_json = COALESCE($10, follow_up_sequence_json),
       max_touches = COALESCE($11, max_touches),
       min_days_between_touches = COALESCE($12, min_days_between_touches),
       discovery_query = COALESCE($13, discovery_query),
       discovery_location = COALESCE($14, discovery_location),
       updated_at = $15
     WHERE id = $16`,
    [
      input.name,
      input.qualificationThreshold,
      input.senderPool !== undefined ? JSON.stringify(input.senderPool) : undefined,
      input.dailyCap,
      input.perSenderCap,
      input.allowedDays !== undefined ? JSON.stringify(input.allowedDays) : undefined,
      input.sendWindowStart,
      input.sendWindowEnd,
      input.timezoneStrategy,
      input.followUpSequence !== undefined ? JSON.stringify(input.followUpSequence) : undefined,
      input.maxTouches,
      input.minDaysBetweenTouches,
      input.discoveryQuery,
      input.discoveryLocation,
      now,
      id,
    ],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthCampaignById(db, id);
}

/** Direct writes for active/rollout_mode — kept separate from the general update above so growthCampaigns.ts's validation (compliance/provider checks before a more-autonomous transition) is always the only path that calls these. */
export async function setGrowthCampaignActive(db: Queryable, id: string, active: boolean): Promise<GrowthCampaign | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(`UPDATE growth_campaigns SET active = $1, updated_at = $2 WHERE id = $3`, [active, now, id]);
  if (result.rowCount === 0) return undefined;
  return getGrowthCampaignById(db, id);
}

export async function setGrowthCampaignRolloutMode(db: Queryable, id: string, rolloutMode: string): Promise<GrowthCampaign | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(`UPDATE growth_campaigns SET rollout_mode = $1, updated_at = $2 WHERE id = $3`, [rolloutMode, now, id]);
  if (result.rowCount === 0) return undefined;
  return getGrowthCampaignById(db, id);
}
