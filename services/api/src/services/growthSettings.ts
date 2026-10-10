import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { GROWTH_AUTONOMOUS_ROLLOUT_MODES, isGrowthRolloutMode, type GrowthRolloutMode } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as settingsRepo from "../repositories/growthSettings";
import type { GrowthSettings, GrowthComplianceSettings } from "../repositories/growthSettings";
import * as deliverabilityRepo from "../repositories/growthDeliverability";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import * as auditRepo from "../repositories/growthAuditLog";
import { isUsingDevGrowthOutboundProvider } from "../growthProviders/outboundSending";

export type { GrowthSettings, GrowthComplianceSettings } from "../repositories/growthSettings";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md, adjustment #10).
 * Rollout mode and the global kill switch live ONLY in
 * `growth_settings` — never derived from an env var or deploy state. A
 * missing env var can only ever make a provider throw `not-configured`
 * (blocking sends); it can never change `rollout_mode` itself.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export async function getGrowthSettingsAdmin(db: Queryable, session: AuthSession): Promise<GrowthSettings> {
  await requireAdmin(db, session);
  return settingsRepo.getOrCreateGrowthSettings(db);
}

export async function getGrowthComplianceSettingsAdmin(db: Queryable, session: AuthSession): Promise<GrowthComplianceSettings> {
  await requireAdmin(db, session);
  return settingsRepo.getOrCreateGrowthComplianceSettings(db);
}

export function isComplianceConfigured(compliance: GrowthComplianceSettings): boolean {
  return Boolean(compliance.mailingAddressLine1 && compliance.city && compliance.state && compliance.postalCode && compliance.country);
}

export interface SetGrowthComplianceSettingsAdminInput {
  mailingAddressLine1: string;
  mailingAddressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export async function setGrowthComplianceSettingsAdmin(
  db: Queryable,
  session: AuthSession,
  input: SetGrowthComplianceSettingsAdminInput,
): Promise<GrowthComplianceSettings> {
  await requireAdmin(db, session);
  const result = await settingsRepo.setGrowthComplianceSettings(db, input);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "compliance_settings",
    details: { field: "mailing_address" },
  });
  return result;
}

/**
 * Every requirement a transition to `limited_autonomous`/`normal` must
 * pass (adjustment #10: "require all mandatory compliance/provider
 * checks to pass"). Returns an empty array when ready. Also surfaced
 * on the admin Deliverability/Settings pages so the gap is visible even
 * while still in `shadow`/`approval`.
 */
export async function getAutonomousRolloutBlockers(db: Queryable): Promise<string[]> {
  const blockers: string[] = [];
  const compliance = await settingsRepo.getOrCreateGrowthComplianceSettings(db);
  if (!isComplianceConfigured(compliance)) blockers.push("Compliance mailing address is not configured.");
  if (isUsingDevGrowthOutboundProvider()) blockers.push("No real outbound sending provider is configured (GROWTH_OUTBOUND_PROVIDER is unset or \"dev\").");

  const accounts = await sendersRepo.listGrowthSendingAccounts(db);
  const enabledAccounts = accounts.filter((a) => a.enabled && a.outboundEnabled);
  if (enabledAccounts.length === 0) blockers.push("No sending account is both enabled and outbound-enabled.");
  for (const account of enabledAccounts) {
    const check = await deliverabilityRepo.getLatestGrowthDeliverabilityCheck(db, account.id);
    if (!check || check.spfStatus !== "pass" || check.dkimStatus !== "pass" || check.dmarcStatus !== "pass") {
      blockers.push(`Sending account "${account.displayName}" does not have a recorded passing SPF/DKIM/DMARC deliverability check.`);
    }
  }
  return blockers;
}

/**
 * The ONLY path that may change the global rollout mode. Requires an
 * explicit admin session + reason; for a target of
 * `limited_autonomous`/`normal`, re-runs `getAutonomousRolloutBlockers`
 * and rejects the transition if anything is missing. Always writes a
 * `growth_audit_log` row.
 */
export async function setGlobalRolloutModeAdmin(
  db: Queryable,
  session: AuthSession,
  targetMode: string,
  reason: string,
): Promise<GrowthSettings> {
  await requireAdmin(db, session);
  if (!isGrowthRolloutMode(targetMode)) throw new Error(`Unknown rollout mode "${targetMode}".`);
  if (!reason.trim()) throw new Error("A reason is required to change the Growth Engine rollout mode.");

  if ((GROWTH_AUTONOMOUS_ROLLOUT_MODES as readonly GrowthRolloutMode[]).includes(targetMode)) {
    const blockers = await getAutonomousRolloutBlockers(db);
    if (blockers.length > 0) {
      throw new Error(`Cannot move to "${targetMode}" -- ${blockers.join(" ")}`);
    }
  }

  const before = await settingsRepo.getOrCreateGrowthSettings(db);
  const updated = await settingsRepo.updateGrowthSettings(db, { rolloutMode: targetMode });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "rollout_mode_changed",
    actorUserId: session.userId,
    targetType: "growth_settings",
    details: { from: before.rolloutMode, to: targetMode, reason },
  });
  return updated;
}

export async function setGlobalKillSwitchAdmin(db: Queryable, session: AuthSession, enabled: boolean, reason: string): Promise<GrowthSettings> {
  await requireAdmin(db, session);
  if (enabled && !reason.trim()) throw new Error("A reason is required to enable the kill switch.");
  const now = new Date().toISOString();
  const updated = await settingsRepo.updateGrowthSettings(db, {
    killSwitchEnabled: enabled,
    killSwitchReason: enabled ? reason : null,
    killSwitchSetByUserId: session.userId,
    killSwitchSetAt: now,
  });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: enabled ? "kill_switch_enabled" : "kill_switch_disabled",
    actorUserId: session.userId,
    targetType: "growth_settings",
    details: { reason },
  });
  return updated;
}

export interface UpdateGrowthPlanningSettingsAdminInput {
  planningConversionRate?: number;
  targetCustomersPerWeek?: number;
  sendingDaysPerWeek?: number;
  complaintRateWarningThreshold?: number;
  bounceRateWarningThreshold?: number;
  minSampleSizeForActualRate?: number;
}

export async function updateGrowthPlanningSettingsAdmin(
  db: Queryable,
  session: AuthSession,
  input: UpdateGrowthPlanningSettingsAdminInput,
): Promise<GrowthSettings> {
  await requireAdmin(db, session);
  const updated = await settingsRepo.updateGrowthSettings(db, input);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "growth_settings",
    details: input as Record<string, unknown>,
  });
  return updated;
}

/** Internal, non-admin-gated read — used by the eligibility gate and cron job handlers, which are already authorized by their own callers (requireAdminContext for UI, CRON_SECRET for jobs). */
export async function getGrowthSettingsInternal(db: Queryable): Promise<GrowthSettings> {
  return settingsRepo.getOrCreateGrowthSettings(db);
}

export async function getGrowthComplianceSettingsInternal(db: Queryable): Promise<GrowthComplianceSettings> {
  return settingsRepo.getOrCreateGrowthComplianceSettings(db);
}
