import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). Single global
 * settings row — kill switch, rollout mode, and every configurable
 * default threshold (adjustment #10: DB-persisted, never derived from an
 * env var). The singleton 'default' row is created lazily on first read
 * via `INSERT ... ON CONFLICT DO NOTHING` with an app-generated ISO
 * timestamp — never seeded by the migration itself (see that file's own
 * comment on why).
 */

export interface GrowthSettings {
  killSwitchEnabled: boolean;
  killSwitchReason?: string;
  killSwitchSetByUserId?: string;
  killSwitchSetAt?: string;
  rolloutMode: string;
  planningConversionRate: number;
  targetCustomersPerWeek: number;
  sendingDaysPerWeek: number;
  complaintRateWarningThreshold: number;
  bounceRateWarningThreshold: number;
  minSampleSizeForActualRate: number;
  updatedAt: string;
}

interface GrowthSettingsRow {
  kill_switch_enabled: boolean;
  kill_switch_reason: string | null;
  kill_switch_set_by_user_id: string | null;
  kill_switch_set_at: string | null;
  rollout_mode: string;
  planning_conversion_rate: number;
  target_customers_per_week: number;
  sending_days_per_week: number;
  complaint_rate_warning_threshold: number;
  bounce_rate_warning_threshold: number;
  min_sample_size_for_actual_rate: number;
  updated_at: string;
}

function toSettings(row: GrowthSettingsRow): GrowthSettings {
  return {
    killSwitchEnabled: row.kill_switch_enabled,
    killSwitchReason: row.kill_switch_reason ?? undefined,
    killSwitchSetByUserId: row.kill_switch_set_by_user_id ?? undefined,
    killSwitchSetAt: row.kill_switch_set_at ?? undefined,
    rolloutMode: row.rollout_mode,
    planningConversionRate: row.planning_conversion_rate,
    targetCustomersPerWeek: row.target_customers_per_week,
    sendingDaysPerWeek: row.sending_days_per_week,
    complaintRateWarningThreshold: row.complaint_rate_warning_threshold,
    bounceRateWarningThreshold: row.bounce_rate_warning_threshold,
    minSampleSizeForActualRate: row.min_sample_size_for_actual_rate,
    updatedAt: row.updated_at,
  };
}

export async function getOrCreateGrowthSettings(db: Queryable): Promise<GrowthSettings> {
  const now = new Date().toISOString();
  await db.query(`INSERT INTO growth_settings (id, updated_at) VALUES ('default', $1) ON CONFLICT (id) DO NOTHING`, [now]);
  const result = await db.query<GrowthSettingsRow>(`SELECT * FROM growth_settings WHERE id = 'default'`);
  return toSettings(result.rows[0]!);
}

export interface UpdateGrowthSettingsInput {
  killSwitchEnabled?: boolean;
  killSwitchReason?: string | null;
  killSwitchSetByUserId?: string | null;
  killSwitchSetAt?: string | null;
  rolloutMode?: string;
  planningConversionRate?: number;
  targetCustomersPerWeek?: number;
  sendingDaysPerWeek?: number;
  complaintRateWarningThreshold?: number;
  bounceRateWarningThreshold?: number;
  minSampleSizeForActualRate?: number;
}

export async function updateGrowthSettings(db: Queryable, input: UpdateGrowthSettingsInput): Promise<GrowthSettings> {
  await getOrCreateGrowthSettings(db);
  const now = new Date().toISOString();
  await db.query(
    `UPDATE growth_settings SET
       kill_switch_enabled = COALESCE($1, kill_switch_enabled),
       kill_switch_reason = COALESCE($2, kill_switch_reason),
       kill_switch_set_by_user_id = COALESCE($3, kill_switch_set_by_user_id),
       kill_switch_set_at = COALESCE($4, kill_switch_set_at),
       rollout_mode = COALESCE($5, rollout_mode),
       planning_conversion_rate = COALESCE($6, planning_conversion_rate),
       target_customers_per_week = COALESCE($7, target_customers_per_week),
       sending_days_per_week = COALESCE($8, sending_days_per_week),
       complaint_rate_warning_threshold = COALESCE($9, complaint_rate_warning_threshold),
       bounce_rate_warning_threshold = COALESCE($10, bounce_rate_warning_threshold),
       min_sample_size_for_actual_rate = COALESCE($11, min_sample_size_for_actual_rate),
       updated_at = $12
     WHERE id = 'default'`,
    [
      input.killSwitchEnabled,
      input.killSwitchReason,
      input.killSwitchSetByUserId,
      input.killSwitchSetAt,
      input.rolloutMode,
      input.planningConversionRate,
      input.targetCustomersPerWeek,
      input.sendingDaysPerWeek,
      input.complaintRateWarningThreshold,
      input.bounceRateWarningThreshold,
      input.minSampleSizeForActualRate,
      now,
      ],
  );
  return getOrCreateGrowthSettings(db);
}

export interface GrowthComplianceSettings {
  mailingAddressLine1?: string;
  mailingAddressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  configuredAt?: string;
}

interface GrowthComplianceSettingsRow {
  mailing_address_line1: string | null;
  mailing_address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
  configured_at: string | null;
}

function toCompliance(row: GrowthComplianceSettingsRow): GrowthComplianceSettings {
  return {
    mailingAddressLine1: row.mailing_address_line1 ?? undefined,
    mailingAddressLine2: row.mailing_address_line2 ?? undefined,
    city: row.city ?? undefined,
    state: row.state ?? undefined,
    postalCode: row.postal_code ?? undefined,
    country: row.country ?? undefined,
    configuredAt: row.configured_at ?? undefined,
  };
}

export async function getOrCreateGrowthComplianceSettings(db: Queryable): Promise<GrowthComplianceSettings> {
  await db.query(`INSERT INTO growth_compliance_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING`);
  const result = await db.query<GrowthComplianceSettingsRow>(`SELECT * FROM growth_compliance_settings WHERE id = 'default'`);
  return toCompliance(result.rows[0]!);
}

export interface SetGrowthComplianceSettingsInput {
  mailingAddressLine1: string;
  mailingAddressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export async function setGrowthComplianceSettings(db: Queryable, input: SetGrowthComplianceSettingsInput): Promise<GrowthComplianceSettings> {
  await getOrCreateGrowthComplianceSettings(db);
  const now = new Date().toISOString();
  await db.query(
    `UPDATE growth_compliance_settings SET
       mailing_address_line1 = $1, mailing_address_line2 = $2, city = $3, state = $4, postal_code = $5, country = $6, configured_at = $7
     WHERE id = 'default'`,
    [input.mailingAddressLine1, input.mailingAddressLine2 ?? null, input.city, input.state, input.postalCode, input.country, now],
  );
  return getOrCreateGrowthComplianceSettings(db);
}
