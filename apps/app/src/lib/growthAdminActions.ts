"use server";

import { redirect } from "next/navigation";
import {
  createGrowthLeadAdmin,
  updateGrowthLeadAdmin,
  addPersonalizationFactAdmin,
  scoreGrowthLeadAdmin,
  rejectGrowthLeadAdmin,
  refreshGrowthLeadResearchAdmin,
  previewGrowthLeadImportAdmin,
  commitGrowthLeadImportAdmin,
  linkGrowthLeadToExistingBusinessAdmin,
  convertGrowthLeadToCreatorAdmin,
  createGrowthCampaignAdmin,
  updateGrowthCampaignAdmin,
  setGrowthCampaignActiveAdmin,
  setGrowthCampaignRolloutModeAdmin,
  createGrowthSendingAccountAdmin,
  updateGrowthSendingAccountAdmin,
  recordGrowthDeliverabilityCheckAdmin,
  addGrowthSuppressionAdmin,
  recordGrowthReplyAdmin,
  setGrowthComplianceSettingsAdmin,
  setGlobalRolloutModeAdmin,
  setGlobalKillSwitchAdmin,
  updateGrowthPlanningSettingsAdmin,
  disconnectGrowthGmailAccountAdmin,
  approveAndSendGrowthTouchAdmin,
  runLeadDiscoveryForCampaignAdmin,
  type GrowthLeadImportClassification,
} from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";

/**
 * Autonomous Growth Engine, Phase 1 — admin Server Actions (see
 * docs/decisions/0044-autonomous-growth-engine.md). Every action calls
 * `requireAdminContext()` first, same as every other `/admin/*` action
 * in this codebase; the `services/growth*.ts` functions underneath
 * independently re-check admin access too.
 */

export interface FormActionState {
  error?: string;
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

export async function createLeadAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  let leadId: string;
  try {
    const lead = await createGrowthLeadAdmin(db, session, {
      leadType: String(formData.get("leadType") ?? "sales"),
      companyName: String(formData.get("companyName") ?? ""),
      contactName: String(formData.get("contactName") ?? ""),
      email: String(formData.get("email") ?? "") || undefined,
      website: String(formData.get("website") ?? "") || undefined,
      phone: String(formData.get("phone") ?? "") || undefined,
      city: String(formData.get("city") ?? "") || undefined,
      state: String(formData.get("state") ?? "") || undefined,
      source: String(formData.get("source") ?? "") || undefined,
    });
    leadId = lead.id;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create this lead." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function updateLeadAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  try {
    await updateGrowthLeadAdmin(db, session, leadId, {
      owner: String(formData.get("owner") ?? "") || undefined,
      researchSummary: String(formData.get("researchSummary") ?? "") || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update this lead." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function addPersonalizationFactAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  try {
    await addPersonalizationFactAdmin(db, session, leadId, {
      fact: String(formData.get("fact") ?? ""),
      sourceType: String(formData.get("sourceType") ?? "manual_research"),
      sourceUrl: String(formData.get("sourceUrl") ?? "") || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not add this fact." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function scoreLeadAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  const signalKeys = formData.getAll("signalKeys").map(String);
  await scoreGrowthLeadAdmin(db, session, leadId, signalKeys);
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function rejectLeadAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  const reason = String(formData.get("reason") ?? "Rejected by admin.");
  await rejectGrowthLeadAdmin(db, session, leadId, reason);
  redirect(`/admin/growth/leads/${leadId}`);
}

/**
 * The one deliberate way to invalidate a lead's stale/broken research
 * and give it a fresh pass through the real pipeline — see
 * `refreshGrowthLeadResearchAdmin`'s own comment for exactly what this
 * does and does not do (never sets a score itself). A plain button
 * click, same confirmation posture as every other single-click admin
 * action on this page (reject, re-score) — its label on the page
 * states the effect plainly rather than hiding it behind a generic
 * "Refresh" wording.
 */
export async function refreshLeadResearchAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  await refreshGrowthLeadResearchAdmin(db, session, leadId);
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function linkLeadToBusinessAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  const businessId = String(formData.get("businessId") ?? "");
  try {
    await linkGrowthLeadToExistingBusinessAdmin(db, session, leadId, businessId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not link this lead." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

export async function convertLeadToCreatorAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  try {
    await convertGrowthLeadToCreatorAdmin(db, session, leadId, {
      slug: String(formData.get("slug") ?? ""),
      email: String(formData.get("email") ?? ""),
      name: String(formData.get("name") ?? "") || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not convert this lead." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

export interface ImportPreviewState {
  error?: string;
  rawText?: string;
  leadType?: string;
  classification?: GrowthLeadImportClassification;
}

export async function previewLeadImportAction(_prevState: ImportPreviewState, formData: FormData): Promise<ImportPreviewState> {
  const { db, session } = await requireAdminContext();
  const rawText = String(formData.get("rawText") ?? "");
  const leadType = String(formData.get("leadType") ?? "sales");
  if (!rawText.trim()) return { rawText, leadType, error: "Paste a lead list first." };
  try {
    const classification = await previewGrowthLeadImportAdmin(db, session, rawText);
    return { rawText, leadType, classification };
  } catch (err) {
    return { rawText, leadType, error: err instanceof Error ? err.message : "Could not parse this list." };
  }
}

export async function importLeadsAction(_prevState: ImportPreviewState, formData: FormData): Promise<ImportPreviewState> {
  const { db, session } = await requireAdminContext();
  const rawText = String(formData.get("rawText") ?? "");
  const leadType = String(formData.get("leadType") ?? "sales");
  try {
    await commitGrowthLeadImportAdmin(db, session, rawText, leadType, "import");
  } catch (err) {
    return { rawText, leadType, error: err instanceof Error ? err.message : "Could not import this list." };
  }
  redirect("/admin/growth/leads");
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

export async function createCampaignAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  let campaignId: string;
  try {
    const campaign = await createGrowthCampaignAdmin(db, session, {
      name: String(formData.get("name") ?? ""),
      leadType: String(formData.get("leadType") ?? "sales"),
    });
    campaignId = campaign.id;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create this campaign." };
  }
  redirect(`/admin/growth/campaigns/${campaignId}`);
}

export async function updateCampaignAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const campaignId = String(formData.get("campaignId") ?? "");
  try {
    await updateGrowthCampaignAdmin(db, session, campaignId, {
      qualificationThreshold: Number(formData.get("qualificationThreshold") ?? 65),
      dailyCap: Number(formData.get("dailyCap") ?? 10),
      perSenderCap: Number(formData.get("perSenderCap") ?? 10),
      sendWindowStart: String(formData.get("sendWindowStart") ?? "09:00"),
      sendWindowEnd: String(formData.get("sendWindowEnd") ?? "17:00"),
      maxTouches: Number(formData.get("maxTouches") ?? 3),
      minDaysBetweenTouches: Number(formData.get("minDaysBetweenTouches") ?? 3),
      senderPool: formData.getAll("senderPool").map(String),
      discoveryQuery: String(formData.get("discoveryQuery") ?? "").trim() || null,
      discoveryLocation: String(formData.get("discoveryLocation") ?? "").trim() || null,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update this campaign." };
  }
  redirect(`/admin/growth/campaigns/${campaignId}`);
}

export async function setCampaignActiveAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const campaignId = String(formData.get("campaignId") ?? "");
  const active = formData.get("active") === "true";
  await setGrowthCampaignActiveAdmin(db, session, campaignId, active);
  redirect(`/admin/growth/campaigns/${campaignId}`);
}

export async function setCampaignRolloutModeAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const campaignId = String(formData.get("campaignId") ?? "");
  try {
    await setGrowthCampaignRolloutModeAdmin(db, session, campaignId, String(formData.get("rolloutMode") ?? ""), String(formData.get("reason") ?? ""));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not change rollout mode." };
  }
  redirect(`/admin/growth/campaigns/${campaignId}`);
}

// ---------------------------------------------------------------------------
// Sending accounts / deliverability
// ---------------------------------------------------------------------------

export async function createSendingAccountAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await createGrowthSendingAccountAdmin(db, session, {
      provider: String(formData.get("provider") ?? "gmail"),
      displayName: String(formData.get("displayName") ?? ""),
      email: String(formData.get("email") ?? ""),
      dailyLimit: Number(formData.get("dailyLimit") ?? 10),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create this sending account." };
  }
  redirect("/admin/growth/senders");
}

export async function toggleSendingAccountAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const id = String(formData.get("id") ?? "");
  await updateGrowthSendingAccountAdmin(db, session, id, {
    enabled: formData.get("enabled") === "true",
    outboundEnabled: formData.get("outboundEnabled") === "true",
  });
  redirect("/admin/growth/senders");
}

export async function recordDeliverabilityCheckAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await recordGrowthDeliverabilityCheckAdmin(db, session, {
      sendingAccountId: String(formData.get("sendingAccountId") ?? ""),
      spfStatus: String(formData.get("spfStatus") ?? "unknown") as "unknown" | "pass" | "fail",
      dkimStatus: String(formData.get("dkimStatus") ?? "unknown") as "unknown" | "pass" | "fail",
      dmarcStatus: String(formData.get("dmarcStatus") ?? "unknown") as "unknown" | "pass" | "fail",
      fromDomainAligned: formData.get("fromDomainAligned") === "on",
      notes: String(formData.get("notes") ?? ""),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not record this check." };
  }
  redirect("/admin/growth/deliverability");
}

// ---------------------------------------------------------------------------
// Suppression / replies
// ---------------------------------------------------------------------------

export async function addSuppressionAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await addGrowthSuppressionAdmin(db, session, {
      email: String(formData.get("email") ?? "") || undefined,
      domain: String(formData.get("domain") ?? "") || undefined,
      reason: String(formData.get("reason") ?? "manual") as never,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not add this suppression entry." };
  }
  redirect("/admin/growth/suppression");
}

export async function recordReplyAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const leadId = String(formData.get("leadId") ?? "");
  try {
    await recordGrowthReplyAdmin(db, session, {
      leadId,
      rawText: String(formData.get("rawText") ?? ""),
      category: String(formData.get("category") ?? "unknown"),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not record this reply." };
  }
  redirect(`/admin/growth/leads/${leadId}`);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function setComplianceSettingsAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await setGrowthComplianceSettingsAdmin(db, session, {
      mailingAddressLine1: String(formData.get("mailingAddressLine1") ?? ""),
      mailingAddressLine2: String(formData.get("mailingAddressLine2") ?? "") || undefined,
      city: String(formData.get("city") ?? ""),
      state: String(formData.get("state") ?? ""),
      postalCode: String(formData.get("postalCode") ?? ""),
      country: String(formData.get("country") ?? "US"),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save the compliance address." };
  }
  redirect("/admin/growth/settings");
}

export async function setGlobalRolloutModeAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await setGlobalRolloutModeAdmin(db, session, String(formData.get("rolloutMode") ?? ""), String(formData.get("reason") ?? ""));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not change the global rollout mode." };
  }
  redirect("/admin/growth/settings");
}

export async function setKillSwitchAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const enabled = formData.get("enabled") === "true";
  const reason = String(formData.get("reason") ?? "Paused by admin.");
  await setGlobalKillSwitchAdmin(db, session, enabled, reason);
  redirect("/admin/growth/settings");
}

export async function updatePlanningSettingsAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  try {
    await updateGrowthPlanningSettingsAdmin(db, session, {
      planningConversionRate: Number(formData.get("planningConversionRate") ?? 0.01),
      targetCustomersPerWeek: Number(formData.get("targetCustomersPerWeek") ?? 1),
      sendingDaysPerWeek: Number(formData.get("sendingDaysPerWeek") ?? 5),
      minSampleSizeForActualRate: Number(formData.get("minSampleSizeForActualRate") ?? 30),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save these settings." };
  }
  redirect("/admin/growth/settings");
}

// ---------------------------------------------------------------------------
// Phase 2 (ADR 0045) — Gmail connection / Approval-mode send
// ---------------------------------------------------------------------------

export async function disconnectGmailAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const sendingAccountId = String(formData.get("sendingAccountId") ?? "");
  await disconnectGrowthGmailAccountAdmin(db, session, sendingAccountId);
  redirect("/admin/growth/senders");
}

export async function runDiscoveryNowAction(formData: FormData): Promise<void> {
  const { db, session } = await requireAdminContext();
  const campaignId = String(formData.get("campaignId") ?? "");
  const summary = await runLeadDiscoveryForCampaignAdmin(db, session, campaignId);
  const skippedParam = summary.skippedReason ? `&discoverySkippedReason=${encodeURIComponent(summary.skippedReason)}` : "";
  redirect(
    `/admin/growth/campaigns/${campaignId}?discoveryFound=${summary.found}&discoveryCreated=${summary.created}&discoveryDuplicates=${summary.duplicates}&discoverySuppressed=${summary.suppressed}${skippedParam}`,
  );
}

export async function approveAndSendTouchAction(_prevState: FormActionState, formData: FormData): Promise<FormActionState> {
  const { db, session } = await requireAdminContext();
  const touchId = String(formData.get("touchId") ?? "");
  const sendingAccountId = String(formData.get("sendingAccountId") ?? "");
  try {
    await approveAndSendGrowthTouchAdmin(db, session, touchId, sendingAccountId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not approve and send this touch." };
  }
  redirect("/admin/growth/queue");
}
