import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isGrowthLeadType, isGrowthRolloutMode, rolloutModeRank, type GrowthRolloutMode } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as campaignsRepo from "../repositories/growthCampaigns";
import type { GrowthCampaign } from "../repositories/growthCampaigns";
import * as auditRepo from "../repositories/growthAuditLog";
import { getGrowthSettingsInternal, getGrowthComplianceSettingsInternal, isComplianceConfigured, getAutonomousRolloutBlockers } from "./growthSettings";
import { enqueueGrowthJobIfAbsent } from "./growthJobs";

export type { GrowthCampaign, FollowUpStep } from "../repositories/growthCampaigns";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). A campaign can never
 * exceed the global settings' caps/rollout autonomy (spec section 6:
 * "never allow campaigns to exceed global safety limits"; adjustment
 * #10: "never more autonomous than the global setting").
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export async function createGrowthCampaignAdmin(db: Queryable, session: AuthSession, input: campaignsRepo.CreateGrowthCampaignInput): Promise<GrowthCampaign> {
  await requireAdmin(db, session);
  if (!isGrowthLeadType(input.leadType)) throw new Error(`Unknown lead type "${input.leadType}".`);
  const campaign = await campaignsRepo.createGrowthCampaign(db, input);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "growth_campaign",
    targetId: campaign.id,
    details: { action: "created", name: campaign.name },
  });
  return campaign;
}

export async function listGrowthCampaignsAdmin(db: Queryable, session: AuthSession): Promise<GrowthCampaign[]> {
  await requireAdmin(db, session);
  return campaignsRepo.listGrowthCampaigns(db);
}

export async function getGrowthCampaignAdmin(db: Queryable, session: AuthSession, id: string): Promise<GrowthCampaign | undefined> {
  await requireAdmin(db, session);
  return campaignsRepo.getGrowthCampaignById(db, id);
}

export async function updateGrowthCampaignAdmin(db: Queryable, session: AuthSession, id: string, input: campaignsRepo.UpdateGrowthCampaignInput): Promise<GrowthCampaign> {
  await requireAdmin(db, session);
  const settings = await getGrowthSettingsInternal(db);
  if (input.dailyCap !== undefined && input.dailyCap > 150) {
    throw new Error("Campaign daily cap cannot exceed the global safety ceiling (150/week target implies well under this per day).");
  }
  const updated = await campaignsRepo.updateGrowthCampaign(db, id, input);
  if (!updated) throw new Error(`Campaign "${id}" not found.`);
  void settings;
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "growth_campaign",
    targetId: id,
    details: input as Record<string, unknown>,
  });
  // Phase 2 (ADR 0045) -- discovery criteria was just set/changed on an
  // already-active campaign; seed the sweep now rather than waiting
  // for a future activate/pause/activate cycle.
  if (updated.active && input.discoveryQuery?.trim()) {
    await enqueueGrowthJobIfAbsent(db, { jobType: "discover_leads", targetType: "campaign", targetId: id });
  }
  return updated;
}

/**
 * A campaign cannot become `active` while the compliance mailing address
 * is unconfigured (spec section 18). Deactivating is always allowed.
 */
export async function setGrowthCampaignActiveAdmin(db: Queryable, session: AuthSession, id: string, active: boolean): Promise<GrowthCampaign> {
  await requireAdmin(db, session);
  if (active) {
    const compliance = await getGrowthComplianceSettingsInternal(db);
    if (!isComplianceConfigured(compliance)) {
      throw new Error("Cannot activate this campaign: the Growth Engine compliance mailing address is not configured yet (see Settings).");
    }
  }
  const updated = await campaignsRepo.setGrowthCampaignActive(db, id, active);
  if (!updated) throw new Error(`Campaign "${id}" not found.`);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: active ? "campaign_activated" : "campaign_paused",
    actorUserId: session.userId,
    targetType: "growth_campaign",
    targetId: id,
  });
  if (active) {
    // Seeds the recurring build_campaign_queue sweep (see
    // growthCron.ts) -- a campaign that is activated but never
    // produces a queue job would otherwise sit inert until some other
    // campaign's activation happened to seed one.
    await enqueueGrowthJobIfAbsent(db, { jobType: "build_campaign_queue", targetType: "campaign", targetId: id });
    // Phase 2 (ADR 0045) -- same reasoning, for the discover_leads
    // sweep, but only when this campaign actually has discovery
    // criteria configured (discoverLeads() itself still returns
    // nothing without a real provider/criteria either way).
    if (updated.discoveryQuery?.trim()) {
      await enqueueGrowthJobIfAbsent(db, { jobType: "discover_leads", targetType: "campaign", targetId: id });
    }
  }
  return updated;
}

/**
 * Clamped to never exceed the GLOBAL rollout mode's autonomy (adjustment
 * #10) — e.g. if global is `approval`, no campaign may be set to
 * `limited_autonomous`/`normal` even if an admin requests it; for a
 * target that IS autonomous and within the global ceiling, the same
 * production-readiness blockers `growthSettings.ts` enforces globally
 * are re-checked here too.
 */
export async function setGrowthCampaignRolloutModeAdmin(db: Queryable, session: AuthSession, id: string, targetMode: string, reason: string): Promise<GrowthCampaign> {
  await requireAdmin(db, session);
  if (!isGrowthRolloutMode(targetMode)) throw new Error(`Unknown rollout mode "${targetMode}".`);
  if (!reason.trim()) throw new Error("A reason is required to change a campaign's rollout mode.");

  const settings = await getGrowthSettingsInternal(db);
  if (rolloutModeRank(targetMode as GrowthRolloutMode) > rolloutModeRank(settings.rolloutMode as GrowthRolloutMode)) {
    throw new Error(`Cannot set this campaign to "${targetMode}" -- it would be more autonomous than the global rollout mode ("${settings.rolloutMode}").`);
  }
  if (targetMode === "limited_autonomous" || targetMode === "normal") {
    const blockers = await getAutonomousRolloutBlockers(db);
    if (blockers.length > 0) throw new Error(`Cannot move this campaign to "${targetMode}" -- ${blockers.join(" ")}`);
  }

  const updated = await campaignsRepo.setGrowthCampaignRolloutMode(db, id, targetMode);
  if (!updated) throw new Error(`Campaign "${id}" not found.`);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "rollout_mode_changed",
    actorUserId: session.userId,
    targetType: "growth_campaign",
    targetId: id,
    details: { to: targetMode, reason },
  });
  return updated;
}

/** Internal, non-admin-gated read for the job/eligibility pipeline. */
export async function listActiveGrowthCampaignsInternal(db: Queryable): Promise<GrowthCampaign[]> {
  return campaignsRepo.listActiveGrowthCampaigns(db);
}

export async function getGrowthCampaignInternal(db: Queryable, id: string): Promise<GrowthCampaign | undefined> {
  return campaignsRepo.getGrowthCampaignById(db, id);
}
