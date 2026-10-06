import { describe, expect, it } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { setUserIsAdmin } from "../repositories/users";
import { createGrowthLeadAdmin, scoreGrowthLeadAdmin, autoQualifyGrowthLead } from "../services/growthLeads";
import { listGrowthJobsByStatus } from "../repositories/growthJobs";
import { addGrowthSuppressionAdmin } from "../services/growthSuppression";
import { evaluateOutboundEligibility } from "../services/growthEligibility";
import { createGrowthCampaignAdmin, setGrowthCampaignActiveAdmin, setGrowthCampaignRolloutModeAdmin } from "../services/growthCampaigns";
import { createGrowthSendingAccountAdmin } from "../services/growthSendingAccounts";
import { recordGrowthDeliverabilityCheckAdmin } from "../services/growthSendingAccounts";
import { setGrowthComplianceSettingsAdmin, setGlobalRolloutModeAdmin, setGlobalKillSwitchAdmin, getGrowthSettingsAdmin } from "../services/growthSettings";
import { recordGrowthReplyAdmin } from "../services/growthReplies";
import { attributeGrowthLeadOnBusinessSignup } from "../services/growthAttribution";
import { getGoalCalculatorResultAdmin } from "../services/growthAnalytics";
import * as touchesRepo from "../repositories/growthTouches";
import * as leadsRepo from "../repositories/growthLeads";
import * as campaignsRepo from "../repositories/growthCampaigns";
import { upsertGrowthEmailVerification } from "../repositories/growthEmailVerifications";
import { enqueueGrowthJob } from "../services/growthJobs";
import { runGrowthQueueSweep } from "../services/growthCron";

const getDb = useTestDb();

async function newAdmin() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Admin Co",
    ownerEmail: `admin-${Math.random()}@example.com`,
    password: "correct-horse-battery",
  });
  await setUserIsAdmin(db, session.userId, true);
  return { db, session };
}

async function newNonAdmin() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Non Admin Co",
    ownerEmail: `nonadmin-${Math.random()}@example.com`,
    password: "correct-horse-battery",
  });
  return { db, session };
}

async function makeQualifiedLead(db: Awaited<ReturnType<typeof getDb>>, session: Awaited<ReturnType<typeof newAdmin>>["session"], email: string) {
  const lead = await createGrowthLeadAdmin(db, session, {
    leadType: "sales",
    companyName: "ABC Window Cleaning",
    email,
    website: "https://abc-example.com",
  });
  const scored = await scoreGrowthLeadAdmin(db, session, lead.id, [
    "operatingBusiness",
    "residentialService",
    "workingWebsite",
    "identifiableContact",
    "relevantEmail",
    "acceptsLeads",
    "onlineEstimateForm",
    "geographicFit",
    "strongProductFit",
  ]);
  return scored;
}

describe("growth leads — admin gating and dedup", () => {
  it("rejects a non-admin caller", async () => {
    const { db, session } = await newNonAdmin();
    await expect(createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "X" })).rejects.toThrow(/admin access required/i);
  });

  it("refuses to create a second lead with the same normalized email", async () => {
    const { db, session } = await newAdmin();
    await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "First Co", email: "dupe@example.com" });
    await expect(createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Second Co", email: "Dupe@Example.com" })).rejects.toThrow(/already exists/i);
  });
});

describe("growthEligibility — the single authoritative gate", () => {
  it("blocks when the lead's email is suppressed, even though every other check passes", async () => {
    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const lead = await makeQualifiedLead(db, session, "suppressed@example.com");
    await upsertGrowthEmailVerification(db, "suppressed@example.com", "valid", "heuristic");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Test Campaign", leadType: "sales", qualificationThreshold: 10 });

    await addGrowthSuppressionAdmin(db, session, { email: "suppressed@example.com", reason: "manual" });

    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.eligible).toBe(false);
    expect(result.blockers.some((b) => /suppressed/i.test(b))).toBe(true);
  });

  it("blocks when the global kill switch is enabled", async () => {
    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const lead = await makeQualifiedLead(db, session, "killswitch@example.com");
    await upsertGrowthEmailVerification(db, "killswitch@example.com", "valid", "heuristic");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Test Campaign", leadType: "sales", qualificationThreshold: 10 });

    await setGlobalKillSwitchAdmin(db, session, true, "testing the kill switch");
    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.eligible).toBe(false);
    expect(result.blockers.some((b) => /kill switch/i.test(b))).toBe(true);
  });

  it("blocks when rollout mode is shadow (the default)", async () => {
    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const lead = await makeQualifiedLead(db, session, "shadow@example.com");
    await upsertGrowthEmailVerification(db, "shadow@example.com", "valid", "heuristic");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Test Campaign", leadType: "sales", qualificationThreshold: 10 });

    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.eligible).toBe(false);
    expect(result.blockers.some((b) => /shadow/i.test(b))).toBe(true);
  });

  it("blocks when the primary contact email has never been verified", async () => {
    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const lead = await makeQualifiedLead(db, session, "unverified@example.com");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Test Campaign", leadType: "sales", qualificationThreshold: 10 });

    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.blockers.some((b) => /not been verified/i.test(b))).toBe(true);
  });

  it("blocks when compliance mailing address is not configured", async () => {
    const { db, session } = await newAdmin();
    const lead = await makeQualifiedLead(db, session, "nocompliance@example.com");
    await upsertGrowthEmailVerification(db, "nocompliance@example.com", "valid", "heuristic");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Test Campaign", leadType: "sales", qualificationThreshold: 10 });

    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.blockers.some((b) => /compliance mailing address/i.test(b))).toBe(true);
  });
});

describe("growth_touches idempotency (lead, campaign, touch_number)", () => {
  it("createGrowthTouchIfAbsent returns undefined for a duplicate (lead, campaign, touchNumber) rather than throwing or creating a second row", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Touch Co", email: "touch@example.com" });
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Touch Campaign", leadType: "sales" });

    const first = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
    expect(first).toBeDefined();
    const second = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi again", body: "Different body" });
    expect(second).toBeUndefined();

    const all = await touchesRepo.listGrowthTouchesForLeadAndCampaign(db, lead.id, campaign.id);
    expect(all).toHaveLength(1);
  });

  it("beginSendingGrowthTouch only succeeds once for the same touch — the send-time idempotency backstop", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Send Co", email: "send@example.com" });
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Send Campaign", leadType: "sales" });
    const touch = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
    expect(touch).toBeDefined();

    const claimed = await touchesRepo.claimDueGrowthTouches(db, "worker-1", 10);
    // The touch is still 'drafted', not 'queued', so nothing is claimed yet.
    expect(claimed).toHaveLength(0);

    await touchesRepo.promoteGrowthTouchToQueued(db, touch!.id, "sender_fake", new Date().toISOString());
    const claimedAfterQueue = await touchesRepo.claimDueGrowthTouches(db, "worker-1", 10);
    expect(claimedAfterQueue).toHaveLength(1);

    const firstBegin = await touchesRepo.beginSendingGrowthTouch(db, touch!.id);
    expect(firstBegin).toBe(true);
    const secondBegin = await touchesRepo.beginSendingGrowthTouch(db, touch!.id);
    expect(secondBegin).toBe(false);
  });
});

describe("replies stop all automated messages immediately", () => {
  it("recording a reply cancels every pending touch and sets the lead to replied", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Reply Co", email: "reply@example.com" });
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Reply Campaign", leadType: "sales" });
    await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
    await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 2, subject: "Follow up", body: "Body 2" });

    await recordGrowthReplyAdmin(db, session, { leadId: lead.id, rawText: "Please stop emailing me", category: "not_interested" });

    const touches = await touchesRepo.listGrowthTouchesForLeadAndCampaign(db, lead.id, campaign.id);
    expect(touches.every((t) => t.status === "canceled")).toBe(true);
    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.status).toBe("replied");
  });

  it("an 'unsubscribe' category reply also suppresses the contact", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Unsub Co", email: "unsub-reply@example.com" });

    await recordGrowthReplyAdmin(db, session, { leadId: lead.id, rawText: "unsubscribe", category: "unsubscribe" });

    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.status).toBe("unsubscribed");

    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Unsub Campaign", leadType: "sales", qualificationThreshold: 1 });
    const result = await evaluateOutboundEligibility(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1 });
    expect(result.eligible).toBe(false);
  });
});

describe("campaign activation requires compliance configuration", () => {
  it("refuses to activate without a configured mailing address, then allows it once configured", async () => {
    const { db, session } = await newAdmin();
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Compliance Campaign", leadType: "sales" });

    await expect(setGrowthCampaignActiveAdmin(db, session, campaign.id, true)).rejects.toThrow(/compliance mailing address/i);

    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const activated = await setGrowthCampaignActiveAdmin(db, session, campaign.id, true);
    expect(activated.active).toBe(true);
  });
});

describe("rollout mode transitions require production-readiness blockers to be resolved", () => {
  it("the blocker list shrinks as each requirement is fixed, but a real outbound provider can never be satisfied in this environment -- the transition stays blocked by design", async () => {
    const { db, session } = await newAdmin();
    const { getAutonomousRolloutBlockers } = await import("../services/growthSettings");
    const { updateGrowthSendingAccountAdmin } = await import("../services/growthSendingAccounts");

    await expect(setGlobalRolloutModeAdmin(db, session, "limited_autonomous", "ramping up")).rejects.toThrow(/compliance mailing address/i);

    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const blockersAfterCompliance = await getAutonomousRolloutBlockers(db);
    expect(blockersAfterCompliance.some((b) => /compliance mailing address/i.test(b))).toBe(false);
    expect(blockersAfterCompliance.some((b) => /no sending account|no real outbound/i.test(b))).toBe(true);

    const account = await createGrowthSendingAccountAdmin(db, session, { provider: "gmail", displayName: "Growth Sender", email: "growth@tallyvis-outreach.example" });
    await recordGrowthDeliverabilityCheckAdmin(db, session, {
      sendingAccountId: account.id,
      spfStatus: "pass",
      dkimStatus: "pass",
      dmarcStatus: "pass",
      fromDomainAligned: true,
    });
    await updateGrowthSendingAccountAdmin(db, session, account.id, { enabled: true, outboundEnabled: true });

    // Compliance, the sending account, and its deliverability check are
    // all now satisfied -- but NO real outbound provider is implemented
    // in this codebase yet (GROWTH_OUTBOUND_PROVIDER unset/"dev"), so
    // the transition must still, correctly, refuse. This is the
    // intended fail-closed behavior, not a test gap: there is no
    // environment variable or admin action that can make real
    // autonomous sending possible without a real provider actually
    // being implemented and configured.
    const finalBlockers = await getAutonomousRolloutBlockers(db);
    expect(finalBlockers).toEqual(["No real outbound sending provider is configured (GROWTH_OUTBOUND_PROVIDER is unset or \"dev\")."]);
    await expect(setGlobalRolloutModeAdmin(db, session, "limited_autonomous", "ramping up")).rejects.toThrow(/no real outbound sending provider/i);
  });

  it("a campaign's rollout mode can never exceed the global rollout mode's autonomy", async () => {
    const { db, session } = await newAdmin();
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Clamp Campaign", leadType: "sales" });
    // Global is still "shadow" (the default) -- a campaign may not jump ahead of it.
    await expect(setGrowthCampaignRolloutModeAdmin(db, session, campaign.id, "limited_autonomous", "testing clamp")).rejects.toThrow(/more autonomous/i);
  });
});

describe("lead attribution by email match", () => {
  it("links a matching sales lead to the new business created by signUp, atomically and only once", async () => {
    const { db, session } = await newAdmin();
    const leadEmail = `prospect-${Math.random()}@example.com`;
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Attribution Co", email: leadEmail });

    const { session: newBizSession } = await signUp(db, { businessName: "Attribution Co", ownerEmail: leadEmail, password: "correct-horse-battery" });

    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.convertedBusinessId).toBe(newBizSession.businessId);
    expect(updatedLead?.status).toBe("converted");

    // Idempotent / cannot be converted twice even if called again directly.
    await attributeGrowthLeadOnBusinessSignup(db, "some_other_business", leadEmail);
    const unchanged = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(unchanged?.convertedBusinessId).toBe(newBizSession.businessId);
  });
});

describe("goal calculator — conservative with small sample sizes, never mutates campaign config", () => {
  it("shows the planning assumption (not an actual rate) below the minimum sample size", async () => {
    const { db, session } = await newAdmin();
    const result = await getGoalCalculatorResultAdmin(db, session);
    expect(result.insufficientData).toBe(true);
    expect(result.conversionRateSource).toBe("planning_assumption");
    expect(result.conversionRate).toBeCloseTo(0.01, 5);
  });

  it("never changes any campaign's daily/sender caps as a side effect", async () => {
    const { db, session } = await newAdmin();
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Untouched Campaign", leadType: "sales", dailyCap: 7, perSenderCap: 3 });
    await getGoalCalculatorResultAdmin(db, session);
    const after = await campaignsRepo.getGrowthCampaignById(db, campaign.id);
    expect(after?.dailyCap).toBe(7);
    expect(after?.perSenderCap).toBe(3);
  });
});

describe("growth settings admin gate", () => {
  it("rejects a non-admin caller for every settings mutation", async () => {
    const { db, session } = await newNonAdmin();
    await expect(getGrowthSettingsAdmin(db, session)).rejects.toThrow(/admin access required/i);
    await expect(setGlobalKillSwitchAdmin(db, session, true, "x")).rejects.toThrow(/admin access required/i);
  });
});

describe("autoQualifyGrowthLead enqueues the verify_email job the pipeline otherwise never creates", () => {
  it("enqueues a verify_email job once a lead has a primary contact email, and never duplicates it on a second run", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Verify Enqueue Co", email: "verify-enqueue@example.com" });

    // qualificationStatus starts "unscored", so this runs the real job-handler path.
    await autoQualifyGrowthLead(db, lead.id);

    const jobs = await listGrowthJobsByStatus(db, "pending");
    const verifyJobsForThisLead = jobs.filter((j) => j.jobType === "verify_email" && j.targetId === lead.id);
    expect(verifyJobsForThisLead).toHaveLength(1);

    // autoQualifyGrowthLead no-ops once already scored -- calling it
    // again (e.g. a re-delivered job) must never create a second
    // verify_email job for the same lead.
    await autoQualifyGrowthLead(db, lead.id);
    const jobsAfterSecondRun = await listGrowthJobsByStatus(db, "pending");
    expect(jobsAfterSecondRun.filter((j) => j.jobType === "verify_email" && j.targetId === lead.id)).toHaveLength(1);
  });

  it("does NOT enqueue a verify_email job for a lead with no contact email (nothing to verify)", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "No Email Co" });

    await autoQualifyGrowthLead(db, lead.id);

    const jobs = await listGrowthJobsByStatus(db, "pending");
    expect(jobs.filter((j) => j.jobType === "verify_email" && j.targetId === lead.id)).toHaveLength(0);
  });
});

describe("recurring build_campaign_queue/discover_leads jobs actually reschedule themselves (regression)", () => {
  it("inserts the next build_campaign_queue occurrence only AFTER the current run is marked succeeded, not before", async () => {
    // Found during the Phase 2.5 controlled real-pipeline verification --
    // see docs/decisions/0048-growth-engine-evidence-grounded-qualification.md.
    // The original code enqueued the next occurrence from inside the
    // switch-case, while the currently-processing job's own row was
    // still `status = 'claimed'`; `enqueueGrowthJobIfAbsent`'s dedup
    // guard matched that very row and silently skipped the insert EVERY
    // time, so this job could in practice only ever run once per
    // campaign, ever. This test proves a second occurrence now actually
    // gets inserted once the first run completes.
    const { db, session } = await newAdmin();
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Reschedule Regression Co", leadType: "sales" });
    await enqueueGrowthJob(db, { jobType: "build_campaign_queue", targetType: "campaign", targetId: campaign.id });

    const result = await runGrowthQueueSweep(db, "test-worker");
    expect(result).toEqual({ claimed: 1, succeeded: 1, failed: 0 });

    const jobs = await listGrowthJobsByStatus(db, "pending");
    const nextOccurrence = jobs.filter((j) => j.jobType === "build_campaign_queue" && j.targetId === campaign.id);
    expect(nextOccurrence).toHaveLength(1);
    expect(new Date(nextOccurrence[0]!.scheduledFor).getTime()).toBeGreaterThan(Date.now());
  });
});
