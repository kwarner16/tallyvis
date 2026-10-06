import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import {
  GROWTH_SENDABLE_VERIFICATION_RESULTS,
  isGrowthLeadContactable,
  rolloutModeRank,
  type GrowthRolloutMode,
} from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as leadsRepo from "../repositories/growthLeads";
import type { GrowthLead } from "../repositories/growthLeads";
import * as campaignsRepo from "../repositories/growthCampaigns";
import type { GrowthCampaign } from "../repositories/growthCampaigns";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import type { GrowthSendingAccount } from "../repositories/growthSendingAccounts";
import * as touchesRepo from "../repositories/growthTouches";
import * as verificationsRepo from "../repositories/growthEmailVerifications";
import { isAddressOrDomainSuppressed } from "./growthSuppression";
import { listGrowthLeadContacts } from "./growthLeadContacts";
import { getGrowthSettingsInternal, getGrowthComplianceSettingsInternal, isComplianceConfigured } from "./growthSettings";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md, adjustment #2). THE
 * ONLY place every one of these checks is written. Every send path —
 * the queue builder's drafted->queued auto-promotion, the send_touch job
 * processor's final pre-send check, and the admin preview below — calls
 * this function. There is no bypass/override: "approval" mode is an
 * ADDITIONAL gate stacked on top of this, never a way around it.
 */

export interface EligibilityCheckInput {
  leadId: string;
  campaignId: string;
  sendingAccountId?: string;
  touchNumber: number;
}

export interface EligibilityResult {
  eligible: boolean;
  blockers: string[];
  reasons: string[];
}

function startOfTodayIso(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

export async function evaluateOutboundEligibility(db: Queryable, input: EligibilityCheckInput): Promise<EligibilityResult> {
  const blockers: string[] = [];
  const reasons: string[] = [];

  const [lead, campaign, settings, compliance] = await Promise.all([
    leadsRepo.getGrowthLeadById(db, input.leadId),
    campaignsRepo.getGrowthCampaignById(db, input.campaignId),
    getGrowthSettingsInternal(db),
    getGrowthComplianceSettingsInternal(db),
  ]);

  if (!lead) return { eligible: false, blockers: ["Lead not found."], reasons };
  if (!campaign) return { eligible: false, blockers: ["Campaign not found."], reasons };

  // Global kill switch overrides everything.
  if (settings.killSwitchEnabled) blockers.push(`Global outbound kill switch is enabled (${settings.killSwitchReason ?? "no reason given"}).`);

  // Rollout mode — effective mode is the LESS autonomous of global/campaign (adjustment #10's clamp, re-verified here independent of growthCampaigns.ts's own clamp on write).
  const effectiveRank = Math.min(
    rolloutModeRank(settings.rolloutMode as GrowthRolloutMode),
    rolloutModeRank(campaign.rolloutMode as GrowthRolloutMode),
  );
  if (effectiveRank <= rolloutModeRank("shadow")) blockers.push("Rollout mode is Shadow — nothing may be sent.");
  else reasons.push(`Effective rollout mode allows sending (rank ${effectiveRank}).`);

  if (!campaign.active) blockers.push("Campaign is not active.");
  if (!isComplianceConfigured(compliance)) blockers.push("Compliance mailing address is not configured.");

  // Lead qualification / contactability.
  if (!isGrowthLeadContactable(lead.status)) blockers.push(`Lead status "${lead.status}" is not contactable.`);
  if (lead.qualificationStatus !== "qualified" && lead.qualificationStatus !== "high_priority") {
    blockers.push(`Lead qualification status "${lead.qualificationStatus}" is not qualified.`);
  }
  if ((lead.leadScore ?? 0) < campaign.qualificationThreshold) {
    blockers.push(`Lead score ${lead.leadScore ?? 0} is below this campaign's qualification threshold (${campaign.qualificationThreshold}).`);
  }
  if (lead.convertedBusinessId || lead.convertedCreatorId) blockers.push("Lead has already converted.");

  // Suppression — checked across EVERY contact of the lead, not just the primary (adjustment #4), plus the lead's own domain.
  const contacts = await listGrowthLeadContacts(db, lead.id);
  const addressesToCheck = contacts.length > 0 ? contacts.map((c) => c.normalizedEmail) : lead.primaryNormalizedEmail ? [lead.primaryNormalizedEmail] : [];
  if (addressesToCheck.length === 0) blockers.push("Lead has no usable contact email.");
  for (const email of addressesToCheck) {
    if (await isAddressOrDomainSuppressed(db, email)) blockers.push(`Contact "${email}" (or its domain) is suppressed.`);
  }

  // Email verification — conservative: only an explicit "valid" result is sendable (spec section 5).
  const primaryEmail = lead.primaryNormalizedEmail;
  if (primaryEmail) {
    const verification = await verificationsRepo.getGrowthEmailVerification(db, primaryEmail);
    if (!verification) blockers.push("Primary contact email has not been verified yet.");
    else if (!(GROWTH_SENDABLE_VERIFICATION_RESULTS as readonly string[]).includes(verification.result)) {
      blockers.push(`Primary contact email verification result ("${verification.result}") is not sendable.`);
    }
  }

  // Touch-sequence invariants.
  if (input.touchNumber > campaign.maxTouches) blockers.push(`Touch ${input.touchNumber} exceeds this campaign's max touches (${campaign.maxTouches}).`);
  const priorTouches = await touchesRepo.listGrowthTouchesForLeadAndCampaign(db, lead.id, campaign.id);
  const lastSent = priorTouches.filter((t) => t.sentAt).sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""))[0];
  if (lastSent?.sentAt) {
    const daysSince = (Date.now() - new Date(lastSent.sentAt).getTime()) / 86_400_000;
    if (daysSince < campaign.minDaysBetweenTouches) {
      blockers.push(`Only ${daysSince.toFixed(1)} days since the last touch; campaign requires at least ${campaign.minDaysBetweenTouches}.`);
    }
  }
  const alreadyThisStep = priorTouches.find((t) => t.touchNumber === input.touchNumber);
  if (alreadyThisStep && ["sent", "delivered", "sending"].includes(alreadyThisStep.status)) {
    blockers.push(`Touch ${input.touchNumber} for this lead/campaign has already been sent (idempotency guard).`);
  }

  // Sending-account-specific checks (only when a specific account is being evaluated — the queue builder may not have picked one yet).
  let sendingAccount: GrowthSendingAccount | undefined;
  if (input.sendingAccountId) {
    sendingAccount = await sendersRepo.getGrowthSendingAccountById(db, input.sendingAccountId);
    if (!sendingAccount) blockers.push("Sending account not found.");
    else {
      if (!sendingAccount.enabled || !sendingAccount.outboundEnabled) blockers.push(`Sending account "${sendingAccount.displayName}" is not enabled for outbound.`);
      if (sendingAccount.cooldownUntil && sendingAccount.cooldownUntil > new Date().toISOString()) {
        blockers.push(`Sending account "${sendingAccount.displayName}" is in cooldown until ${sendingAccount.cooldownUntil}.`);
      }
      const todayIso = startOfTodayIso();
      const sentToday = await touchesRepo.countSentGrowthTouchesForAccountToday(db, sendingAccount.id, todayIso);
      if (sentToday >= sendingAccount.dailyLimit) blockers.push(`Sending account "${sendingAccount.displayName}" has reached its daily limit (${sendingAccount.dailyLimit}).`);
    }
  } else if (campaign.senderPool.length === 0) {
    blockers.push("Campaign has no sending accounts configured.");
  }

  // Campaign daily cap.
  const todayIso = startOfTodayIso();
  const campaignSentToday = await touchesRepo.countSentGrowthTouchesForCampaignToday(db, campaign.id, todayIso);
  if (campaignSentToday >= campaign.dailyCap) blockers.push(`Campaign has reached its daily cap (${campaign.dailyCap}).`);

  // Global daily cap — the implicit ceiling is the sum of every enabled sending account's own daily limit (no separate global number to keep in sync; see ADR 0046's "What this does NOT touch").
  const accounts = await sendersRepo.listGrowthSendingAccounts(db);
  const enabledAccounts = accounts.filter((a) => a.enabled && a.outboundEnabled);
  const globalCap = enabledAccounts.reduce((sum, a) => sum + a.dailyLimit, 0);
  let globalSentToday = 0;
  for (const account of enabledAccounts) {
    globalSentToday += await touchesRepo.countSentGrowthTouchesForAccountToday(db, account.id, todayIso);
  }
  if (globalCap > 0 && globalSentToday >= globalCap) blockers.push(`Global daily cap reached (${globalSentToday}/${globalCap} across all sending accounts).`);

  // Allowed day / send window (server/sender local time — see ADR 0046's "Intentionally deferred" for why recipient-local timezone isn't implemented in Phase 1).
  const now = new Date();
  if (!campaign.allowedDays.includes(now.getDay())) blockers.push(`Today is not an allowed sending day for this campaign.`);
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (hhmm < campaign.sendWindowStart || hhmm > campaign.sendWindowEnd) {
    blockers.push(`Current time ${hhmm} is outside the campaign's send window (${campaign.sendWindowStart}-${campaign.sendWindowEnd}).`);
  }

  return { eligible: blockers.length === 0, blockers, reasons };
}

export interface PreviewEntry {
  lead: GrowthLead;
  eligible: boolean;
  blockers: string[];
}

/**
 * Dry-run preview (adjustment #11) — runs every candidate lead through
 * the SAME `evaluateOutboundEligibility` above without creating or
 * transitioning any `growth_touches` row, so this can never drift out
 * of sync with what the real send path does.
 */
export async function previewOutboundBatchAdmin(db: Queryable, session: AuthSession, campaignId: string, limit = 50): Promise<PreviewEntry[]> {
  if (!(await isAdminSession(db, session))) throw new Error("Admin access required.");
  const campaign = await campaignsRepo.getGrowthCampaignById(db, campaignId);
  if (!campaign) throw new Error(`Campaign "${campaignId}" not found.`);
  const candidates = await leadsRepo.listCandidateLeadsForCampaign(db, campaignId, campaign.leadType, limit);
  const entries: PreviewEntry[] = [];
  for (const lead of candidates) {
    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId, touchNumber: 1 });
    entries.push({ lead, eligible: result.eligible, blockers: result.blockers });
  }
  return entries;
}

export type { GrowthCampaign, GrowthLead };
