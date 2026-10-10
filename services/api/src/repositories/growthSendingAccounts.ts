import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/** Autonomous Growth Engine, Phase 1 (see docs/decisions/0044-autonomous-growth-engine.md). */

export interface GrowthSendingAccount {
  id: string;
  provider: string;
  displayName: string;
  email: string;
  purpose?: string;
  enabled: boolean;
  outboundEnabled: boolean;
  dailyLimit: number;
  sendsToday: number;
  sendsTodayDate?: string;
  reputationStatus: string;
  authenticationStatus: string;
  lastSentAt?: string;
  cooldownUntil?: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthSendingAccountRow {
  id: string;
  provider: string;
  display_name: string;
  email: string;
  purpose: string | null;
  enabled: boolean;
  outbound_enabled: boolean;
  daily_limit: number;
  sends_today: number;
  sends_today_date: string | null;
  reputation_status: string;
  authentication_status: string;
  last_sent_at: string | null;
  cooldown_until: string | null;
  created_at: string;
  updated_at: string;
}

function toGrowthSendingAccount(row: GrowthSendingAccountRow): GrowthSendingAccount {
  return {
    id: row.id,
    provider: row.provider,
    displayName: row.display_name,
    email: row.email,
    purpose: row.purpose ?? undefined,
    enabled: row.enabled,
    outboundEnabled: row.outbound_enabled,
    dailyLimit: row.daily_limit,
    sendsToday: row.sends_today,
    sendsTodayDate: row.sends_today_date ?? undefined,
    reputationStatus: row.reputation_status,
    authenticationStatus: row.authentication_status,
    lastSentAt: row.last_sent_at ?? undefined,
    cooldownUntil: row.cooldown_until ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateGrowthSendingAccountInput {
  provider: string;
  displayName: string;
  email: string;
  purpose?: string;
  dailyLimit?: number;
}

export async function createGrowthSendingAccount(db: Queryable, input: CreateGrowthSendingAccountInput): Promise<GrowthSendingAccount> {
  const id = makeId("growthsender");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_sending_accounts (id, provider, display_name, email, purpose, enabled, outbound_enabled, daily_limit, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, FALSE, FALSE, $6, $7, $7)`,
    [id, input.provider, input.displayName, input.email, input.purpose ?? null, input.dailyLimit ?? 10, now],
  );
  const result = await db.query<GrowthSendingAccountRow>(`SELECT * FROM growth_sending_accounts WHERE id = $1`, [id]);
  return toGrowthSendingAccount(result.rows[0]!);
}

export async function getGrowthSendingAccountById(db: Queryable, id: string): Promise<GrowthSendingAccount | undefined> {
  const result = await db.query<GrowthSendingAccountRow>(`SELECT * FROM growth_sending_accounts WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toGrowthSendingAccount(row) : undefined;
}

export async function listGrowthSendingAccounts(db: Queryable): Promise<GrowthSendingAccount[]> {
  const result = await db.query<GrowthSendingAccountRow>(`SELECT * FROM growth_sending_accounts ORDER BY created_at ASC`);
  return result.rows.map(toGrowthSendingAccount);
}

export interface UpdateGrowthSendingAccountInput {
  displayName?: string;
  purpose?: string | null;
  enabled?: boolean;
  outboundEnabled?: boolean;
  dailyLimit?: number;
  reputationStatus?: string;
  authenticationStatus?: string;
  cooldownUntil?: string | null;
}

export async function updateGrowthSendingAccount(db: Queryable, id: string, input: UpdateGrowthSendingAccountInput): Promise<GrowthSendingAccount | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_sending_accounts SET
       display_name = COALESCE($1, display_name),
       purpose = COALESCE($2, purpose),
       enabled = COALESCE($3, enabled),
       outbound_enabled = COALESCE($4, outbound_enabled),
       daily_limit = COALESCE($5, daily_limit),
       reputation_status = COALESCE($6, reputation_status),
       authentication_status = COALESCE($7, authentication_status),
       cooldown_until = COALESCE($8, cooldown_until),
       updated_at = $9
     WHERE id = $10`,
    [
      input.displayName,
      input.purpose,
      input.enabled,
      input.outboundEnabled,
      input.dailyLimit,
      input.reputationStatus,
      input.authenticationStatus,
      input.cooldownUntil,
      now,
      id,
    ],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthSendingAccountById(db, id);
}

/** Atomic per-account daily-cap increment, rolling the counter over when `sends_today_date` is stale — the DB-level half of the per-sender cap check (growthEligibility.ts does the pre-check; this does the actual bounded increment at send time). */
export async function incrementGrowthSendingAccountSendsToday(db: Queryable, id: string, todayDate: string): Promise<GrowthSendingAccount | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_sending_accounts SET
       sends_today = CASE WHEN sends_today_date = $1 THEN sends_today + 1 ELSE 1 END,
       sends_today_date = $1,
       last_sent_at = $2,
       updated_at = $2
     WHERE id = $3`,
    [todayDate, now, id],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthSendingAccountById(db, id);
}
