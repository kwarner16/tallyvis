import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawPropertyObservation } from "@tallyvis/ai";
import type { WindowCleaningCharacteristics } from "@tallyvis/types";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { createQuote, createQuotePublic } from "../services/quotes";
import { generateShareLink } from "../services/quoteSharing";
import { deleteAccount, AccountDeletionError } from "../services/accountDeletion";
import { upsertSubscription } from "../repositories/subscriptions";
import { createBillingCharge } from "../repositories/billingCharges";
import { requestPasswordReset } from "../services/passwordReset";
import { createCreator, getCreatorById } from "../repositories/creators";
import { createCreatorReferral, getCreatorReferralById } from "../repositories/creatorReferrals";
import { createCreatorCommission, getCreatorCommissionById } from "../repositories/creatorCommissions";
import { createFeedback } from "../repositories/feedback";
import { saveBenchmarkCase } from "../services/benchmarkCases";
import { createSalesProspect } from "../repositories/salesProspects";
import { createSalesCall, getSalesCallById } from "../repositories/salesCalls";
import { createGrowthSendingAccount } from "../repositories/growthSendingAccounts";
import { upsertGrowthSendingAccountCredential, getGrowthSendingAccountCredential } from "../repositories/growthSendingAccountCredentials";
import { createCreatorApplication, rejectCreatorApplication, getCreatorApplicationById } from "../repositories/creatorApplications";
import { createGrowthLead, getGrowthLeadById, markGrowthLeadConvertedToBusiness } from "../repositories/growthLeads";
import { recordGrowthDeliverabilityCheck, getLatestGrowthDeliverabilityCheck } from "../repositories/growthDeliverability";
import { updateGrowthSettings, getOrCreateGrowthSettings } from "../repositories/growthSettings";
import { recordGrowthAuditLogEntry, listRecentGrowthAuditLogEntries } from "../repositories/growthAuditLog";
import type { Queryable } from "../db/pg/client";

const getDb = useTestDb();

/**
 * V1 account/product features phase (see
 * docs/decisions/0019-account-settings-and-google-auth.md). Deletion and
 * subscription cancellation are separate concepts — these tests verify
 * both the Stripe-first ordering (Part 9 of the phase brief) and that
 * every tenant-owned table is actually cleared (Part 7/10), not just the
 * obvious ones.
 */

const sampleQuoteInput = () => ({
  customer: { name: "Jordan Rivera", email: "jordan@example.com" },
  property: { propertyType: "single-family" as const, stories: 1, address: "1 Test St" },
  servicePreferences: { interiorCleaning: false, screens: false, tracks: false, hardWaterTreatment: "unsure" as const },
  notes: "",
  photos: [],
  analysis: {
    characteristics: {
      vertical: "window-cleaning" as const,
      windowCount: 15,
      windowType: "double-hung" as const,
      paneCount: 0,
      stories: 1,
      screens: 0,
      tracks: 0,
      accessibility: "easy" as const,
      condition: "good" as const,
      hardWaterStaining: false,
      estimatedLaborHours: 1.5,
      interiorCleaning: false,
    },
    metadata: { confidence: "high" as const },
  },
});

async function setUp(email = "owner@sparkle.example") {
  const db = getDb();
  const { session } = await signUp(db, { businessName: "Sparkle Windows", ownerEmail: email, password: "correct-horse-battery" });
  return { db, session };
}

async function countRows(db: Queryable, table: string, businessId: string, column = "business_id"): Promise<number> {
  const result = await db.query<{ c: string }>(`SELECT COUNT(*) as c FROM ${table} WHERE ${column} = $1`, [businessId]);
  return Number(result.rows[0]!.c);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deleteAccount — tenant data removal", () => {
  it("removes every tenant-owned table's rows for this business: quotes, customers, pricing configs, share tokens, subscriptions, billing charges, users, sessions, and the business itself", async () => {
    const { db, session } = await setUp();
    const quote = await createQuote(db, session, sampleQuoteInput());
    await generateShareLink(db, session, quote.id);
    await upsertSubscription(db, session.businessId, { planId: "growth", status: "active" });
    await createBillingCharge(db, session.businessId, { kind: "website_installation", amountCents: 29900, currency: "USD" });
    await requestPasswordReset(db, "owner@sparkle.example", (token) => `https://x/reset?token=${token}`);

    // Sanity: confirm everything actually exists before deleting.
    expect(await countRows(db, "quotes", session.businessId)).toBe(1);
    expect(await countRows(db, "customers", session.businessId)).toBe(1);
    expect(await countRows(db, "pricing_configurations", session.businessId)).toBe(1);
    expect(await countRows(db, "quote_share_tokens", session.businessId)).toBe(1);
    expect(await countRows(db, "subscriptions", session.businessId)).toBe(1);
    expect(await countRows(db, "billing_charges", session.businessId)).toBe(1);
    expect(await countRows(db, "sessions", session.businessId)).toBeGreaterThan(0);
    const userIdResult = await db.query<{ id: string }>("SELECT id FROM users WHERE business_id = $1", [session.businessId]);
    const userId = userIdResult.rows[0]!.id;
    expect(await countRows(db, "password_reset_tokens", userId, "user_id")).toBe(1);

    await deleteAccount(db, session);

    for (const table of ["quotes", "customers", "pricing_configurations", "quote_share_tokens", "subscriptions", "billing_charges", "sessions", "users"]) {
      expect(await countRows(db, table, session.businessId)).toBe(0);
    }
    const businessResult = await db.query("SELECT * FROM businesses WHERE id = $1", [session.businessId]);
    expect(businessResult.rows[0]).toBeUndefined();
    expect(await countRows(db, "password_reset_tokens", userId, "user_id")).toBe(0);
  });

  it("does NOT touch a different business's data", async () => {
    const db = getDb();
    const { session: sessionA } = await signUp(db, { businessName: "Business A", ownerEmail: "a@example.com", password: "correct-horse-battery" });
    const { session: sessionB } = await signUp(db, { businessName: "Business B", ownerEmail: "b@example.com", password: "correct-horse-battery" });
    await createQuote(db, sessionA, sampleQuoteInput());
    await createQuote(db, sessionB, sampleQuoteInput());

    await deleteAccount(db, sessionA);

    const businessBResult = await db.query("SELECT * FROM businesses WHERE id = $1", [sessionB.businessId]);
    expect(businessBResult.rows[0]).toBeTruthy();
    expect(await countRows(db, "quotes", sessionB.businessId)).toBe(1);
  });
});

describe("deleteAccount — 2026-10 production incident: newer tables added after this list was last updated", () => {
  /**
   * Reproduces the exact production failure verbatim ("update or delete
   * on table \"businesses\" violates foreign key constraint
   * \"creator_referrals_business_id_fkey\"") by giving a business a real
   * creator referral + commission before deleting it — the scenario
   * `deleteAllBusinessData` had no handling for at all until migration
   * 0020 + this fix.
   */
  it("deletes a business that was referred by a Founding Creator and has a commission on file, instead of failing with a foreign-key violation", async () => {
    const { db, session } = await setUp();
    const creator = await createCreator(db, {
      slug: "ben",
      name: "Ben Creator",
      email: "ben@creator.example",
      platform: "youtube",
      profileUrl: "https://youtube.com/ben",
      status: "active",
      commissionRateBps: 2000,
      commissionDurationMonths: 12,
      notes: "",
    });
    const referral = await createCreatorReferral(db, {
      creatorId: creator.id,
      businessId: session.businessId,
      firstObservedAt: new Date().toISOString(),
      signedUpAt: new Date().toISOString(),
    });
    const commission = await createCreatorCommission(db, {
      creatorId: creator.id,
      referralId: referral.id,
      businessId: session.businessId,
      stripeInvoiceId: "in_test_123",
      collectedAmountCents: 10000,
      commissionableAmountCents: 10000,
      currency: "usd",
      commissionRateBps: 2000,
      commissionAmountCents: 2000,
    });

    // Before the fix, this threw AccountDeletionError wrapping the real
    // Postgres FK violation — see services/accountDeletion.ts's own
    // console.error line, which is exactly what production logged.
    await expect(deleteAccount(db, session)).resolves.toBeUndefined();

    const businessResult = await db.query("SELECT * FROM businesses WHERE id = $1", [session.businessId]);
    expect(businessResult.rows[0]).toBeUndefined();

    // The referral/commission rows are RETAINED (never deleted — see
    // migration 0020's comment: this is Kyle's real financial/audit
    // trail of what he owes or has paid this creator), just detached
    // from the now-gone business.
    const retainedReferral = await getCreatorReferralById(db, referral.id);
    expect(retainedReferral).toBeTruthy();
    expect(retainedReferral?.businessId).toBeNull();

    const retainedCommission = await getCreatorCommissionById(db, commission.id);
    expect(retainedCommission).toBeTruthy();
    expect(retainedCommission?.businessId).toBeNull();
    expect(retainedCommission?.commissionAmountCents).toBe(2000);
    expect(retainedCommission?.stripeInvoiceId).toBe("in_test_123");
  });

  it("detaches (never deletes) a creator's own complimentary-access business link", async () => {
    const { db, session } = await setUp();
    const creator = await createCreator(db, {
      slug: "founder-ben",
      name: "Founder Ben",
      email: "founderben@creator.example",
      platform: "tiktok",
      profileUrl: "https://tiktok.com/@founderben",
      status: "active",
      commissionRateBps: 2000,
      commissionDurationMonths: 12,
      notes: "",
    });
    await db.query("UPDATE creators SET business_id = $1 WHERE id = $2", [session.businessId, creator.id]);

    await deleteAccount(db, session);

    const retainedCreator = await getCreatorById(db, creator.id);
    expect(retainedCreator).toBeTruthy();
    expect(retainedCreator?.businessId).toBeUndefined();
  });

  it("deletes benchmark cases (internal AI-testing harness data) for the business", async () => {
    const { db, session } = await setUp();
    const observation: RawPropertyObservation = {
      vertical: "window-cleaning",
      stories: { status: "observed", value: 2, confidence: "high" },
      windowCount: { status: "observed", value: 6, confidence: "high" },
      windowType: { status: "observed", value: "double-hung", confidence: "high" },
      screens: { status: "observed", value: 4, confidence: "high" },
      tracks: { status: "observed", value: 4, confidence: "high" },
      accessibility: { status: "observed", value: "moderate", confidence: "high" },
      condition: { status: "observed", value: "good", confidence: "high" },
      hardWaterStaining: { status: "observed", value: false, confidence: "high" },
      overallConfidence: "high",
      warnings: [],
      evidence: { coverage: "complete", overallEvidence: "sufficient", issues: [] },
    };
    const characteristics: WindowCleaningCharacteristics = {
      vertical: "window-cleaning",
      windowCount: 6,
      windowType: "double-hung",
      paneCount: 0,
      stories: 2,
      screens: 4,
      tracks: 4,
      accessibility: "moderate",
      condition: "good",
      hardWaterStaining: false,
      estimatedLaborHours: 1.5,
      interiorCleaning: false,
    };
    await saveBenchmarkCase(db, session, {
      testedAt: new Date().toISOString(),
      notes: "",
      conditions: ["clear_daylight"],
      photoCount: 3,
      observation,
      reconciledCharacteristics: characteristics,
      confirmedCharacteristics: characteristics,
      anyUnsure: false,
      groundTruth: {},
    });
    expect(await countRows(db, "benchmark_cases", session.businessId)).toBe(1);

    await deleteAccount(db, session);

    expect(await countRows(db, "benchmark_cases", session.businessId)).toBe(0);
  });

  it("deletes feedback submitted by the business", async () => {
    const { db, session } = await setUp();
    const userIdResult = await db.query<{ id: string }>("SELECT id FROM users WHERE business_id = $1", [session.businessId]);
    const userId = userIdResult.rows[0]!.id;
    await createFeedback(db, {
      businessId: session.businessId,
      userId,
      type: "bug",
      message: "Something broke.",
      contactMe: false,
    });
    expect(await countRows(db, "feedback", session.businessId)).toBe(1);

    await deleteAccount(db, session);

    expect(await countRows(db, "feedback", session.businessId)).toBe(0);
  });

  it("deletes a business with marketing acquisition attribution and a stamped activation, instead of failing with a foreign-key violation (integration/autonomous-growth: feature/self-serve-activation's activated_at + feature/seo-growth-engine's business_acquisition, merged together for the first time here)", async () => {
    const { db, session } = await setUp();

    // Every signUp call writes a business_acquisition row automatically
    // (even an untagged "direct" one — see attributeAcquisition's own
    // "ALWAYS writes a row" contract), so this scenario is actually the
    // default case post-merge, not a rare edge case.
    expect(await countRows(db, "business_acquisition", session.businessId)).toBe(1);

    await createQuotePublic(db, session.businessId, sampleQuoteInput());
    const activated = await db.query<{ activated_at: string | null }>("SELECT activated_at FROM businesses WHERE id = $1", [
      session.businessId,
    ]);
    expect(activated.rows[0]!.activated_at).toBeTruthy();

    await expect(deleteAccount(db, session)).resolves.toBeUndefined();

    const businessResult = await db.query("SELECT * FROM businesses WHERE id = $1", [session.businessId]);
    expect(businessResult.rows[0]).toBeUndefined();

    // business_acquisition is plain marketing analytics, not a
    // financial/audit record — deleted outright, unlike
    // creator_referrals/creator_commissions above.
    expect(await countRows(db, "business_acquisition", session.businessId)).toBe(0);
  });

  it("detaches (never deletes) a sales-call record started by the deleted user — Kyle's own internal sales activity log", async () => {
    const { db, session } = await setUp();
    const prospect = await createSalesProspect(db, {
      businessName: "Some Prospect LLC",
      phone: "352-555-0100",
      normalizedPhone: "+13525550100",
    });
    const call = await createSalesCall(db, prospect.id, session.userId);

    await deleteAccount(db, session);

    const retainedCall = await getSalesCallById(db, call.id);
    expect(retainedCall).toBeTruthy();
    expect(retainedCall?.startedByUserId).toBeNull();
  });

  it("deletes a business whose user connected a Growth Engine Gmail sending account, instead of failing with a foreign-key violation (growth_sending_account_credentials.connected_by_user_id — see docs/decisions/0045-growth-engine-phase-2-providers.md)", async () => {
    const { db, session } = await setUp();
    const sendingAccount = await createGrowthSendingAccount(db, {
      provider: "gmail",
      displayName: "Outreach inbox",
      email: "outreach@tallyvis.com",
    });
    await upsertGrowthSendingAccountCredential(db, {
      sendingAccountId: sendingAccount.id,
      provider: "gmail",
      encryptedRefreshToken: "ciphertext",
      scopes: ["https://www.googleapis.com/auth/gmail.send"],
      connectedGoogleEmail: "outreach@tallyvis.com",
      connectedByUserId: session.userId,
    });

    await expect(deleteAccount(db, session)).resolves.toBeUndefined();

    // The sending account and its credential are shared growth-engine
    // infrastructure, not this business's data — detached, never deleted.
    const retainedCredential = await getGrowthSendingAccountCredential(db, sendingAccount.id);
    expect(retainedCredential).toBeTruthy();
    expect(retainedCredential?.connectedByUserId).toBeUndefined();
  });

  it("detaches (never deletes) a creator application reviewed by the deleted user", async () => {
    const { db, session } = await setUp();
    const application = await createCreatorApplication(db, {
      name: "Jamie Lee",
      email: "jamie@example.com",
      normalizedEmail: "jamie@example.com",
      creatorOrBrandName: "Jamie Lee",
      primaryPlatform: "youtube",
      profileUrl: "https://youtube.com/@jamielee",
      contentDescription: "Home improvement content.",
    });
    await rejectCreatorApplication(db, application.id, { adminNotes: "Not a fit", reviewedByUserId: session.userId });

    await deleteAccount(db, session);

    const retainedApplication = await getCreatorApplicationById(db, application.id);
    expect(retainedApplication).toBeTruthy();
    expect(retainedApplication?.reviewedByUserId).toBeUndefined();
  });

  it("detaches (never deletes) a growth-engine sales lead that converted into the deleted business", async () => {
    const { db, session } = await setUp();
    const lead = await createGrowthLead(db, { leadType: "sales", companyName: "Some Prospect LLC" });
    await markGrowthLeadConvertedToBusiness(db, lead.id, session.businessId);

    await deleteAccount(db, session);

    const retainedLead = await getGrowthLeadById(db, lead.id);
    expect(retainedLead).toBeTruthy();
    expect(retainedLead?.convertedBusinessId).toBeUndefined();
  });

  it("detaches (never deletes) a growth-engine deliverability check recorded by the deleted user", async () => {
    const { db, session } = await setUp();
    const sendingAccount = await createGrowthSendingAccount(db, { provider: "gmail", displayName: "Outreach inbox", email: "outreach@tallyvis.com" });
    await recordGrowthDeliverabilityCheck(db, {
      sendingAccountId: sendingAccount.id,
      spfStatus: "pass",
      dkimStatus: "pass",
      dmarcStatus: "pass",
      fromDomainAligned: true,
      checkedByUserId: session.userId,
    });

    await deleteAccount(db, session);

    const retainedCheck = await getLatestGrowthDeliverabilityCheck(db, sendingAccount.id);
    expect(retainedCheck).toBeTruthy();
    expect(retainedCheck?.checkedByUserId).toBeUndefined();
  });

  it("detaches (never deletes) the growth-engine global kill switch's set-by-user when that admin's business is deleted", async () => {
    const { db, session } = await setUp();
    await updateGrowthSettings(db, { killSwitchEnabled: true, killSwitchReason: "Manual pause", killSwitchSetByUserId: session.userId });

    await deleteAccount(db, session);

    const settings = await getOrCreateGrowthSettings(db);
    expect(settings.killSwitchEnabled).toBe(true);
    expect(settings.killSwitchSetByUserId).toBeUndefined();
  });

  it("detaches (never deletes) a growth-engine audit-log entry recorded by the deleted user", async () => {
    const { db, session } = await setUp();
    const entry = await recordGrowthAuditLogEntry(db, { eventType: "lead.rejected", actorUserId: session.userId, targetType: "growth_lead", targetId: "some-lead-id" });

    await deleteAccount(db, session);

    const entries = await listRecentGrowthAuditLogEntries(db);
    const retainedEntry = entries.find((e) => e.id === entry.id);
    expect(retainedEntry).toBeTruthy();
    expect(retainedEntry?.actorUserId).toBeUndefined();
  });
});

describe("deleteAccount — Stripe-first ordering", () => {
  it("cancels a real, active Stripe subscription BEFORE deleting local data", async () => {
    const { db, session } = await setUp();
    await upsertSubscription(db, session.businessId, { planId: "growth", status: "active", providerSubscriptionId: "sub_real_123" });

    const billing = await import("../billing");
    const spy = vi.spyOn(billing, "cancelSubscriptionImmediately").mockResolvedValue(undefined);

    await deleteAccount(db, session);

    expect(spy).toHaveBeenCalledWith("sub_real_123");
    const businessResult = await db.query("SELECT * FROM businesses WHERE id = $1", [session.businessId]);
    expect(businessResult.rows[0]).toBeUndefined();
  });

  it("does NOT call Stripe when there's no subscription at all (legacy/never-subscribed business)", async () => {
    const { db, session } = await setUp();
    const billing = await import("../billing");
    const spy = vi.spyOn(billing, "cancelSubscriptionImmediately");

    await deleteAccount(db, session);

    expect(spy).not.toHaveBeenCalled();
  });

  it("does NOT call Stripe when the subscription is already canceled", async () => {
    const { db, session } = await setUp();
    await upsertSubscription(db, session.businessId, { planId: "growth", status: "canceled", providerSubscriptionId: "sub_already_gone" });
    const billing = await import("../billing");
    const spy = vi.spyOn(billing, "cancelSubscriptionImmediately");

    await deleteAccount(db, session);

    expect(spy).not.toHaveBeenCalled();
  });

  it("aborts entirely and deletes NOTHING when Stripe cancellation fails — a safe, recoverable error, not a partial deletion", async () => {
    const { db, session } = await setUp();
    await upsertSubscription(db, session.businessId, { planId: "growth", status: "active", providerSubscriptionId: "sub_will_fail" });
    await createQuote(db, session, sampleQuoteInput());

    const billing = await import("../billing");
    vi.spyOn(billing, "cancelSubscriptionImmediately").mockRejectedValue(new Error("Stripe is down"));

    await expect(deleteAccount(db, session)).rejects.toThrow(AccountDeletionError);

    // Nothing was deleted — the business, its subscription, and its quote all still exist.
    const businessResult = await db.query("SELECT * FROM businesses WHERE id = $1", [session.businessId]);
    expect(businessResult.rows[0]).toBeTruthy();
    expect(await countRows(db, "subscriptions", session.businessId)).toBe(1);
    expect(await countRows(db, "quotes", session.businessId)).toBe(1);
  });
});

describe("deleteAccount — session revocation and idempotency", () => {
  it("revokes every session for this user", async () => {
    const { db, session } = await setUp();
    expect(await countRows(db, "sessions", session.businessId)).toBeGreaterThan(0);

    await deleteAccount(db, session);

    expect(await countRows(db, "sessions", session.userId, "user_id")).toBe(0);
  });

  it("a second, sequential call with the same (now-stale) session completes harmlessly rather than throwing", async () => {
    const { db, session } = await setUp();
    await deleteAccount(db, session);

    await expect(deleteAccount(db, session)).resolves.toBeUndefined();
  });

  it("rejects a second CONCURRENT deletion attempt for the same business while the first is still in flight", async () => {
    const { db, session } = await setUp();
    await upsertSubscription(db, session.businessId, { planId: "growth", status: "active", providerSubscriptionId: "sub_slow" });

    const billing = await import("../billing");
    let resolveFirst!: () => void;
    const firstCallPending = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    vi.spyOn(billing, "cancelSubscriptionImmediately").mockReturnValueOnce(firstCallPending);

    const firstDeletion = deleteAccount(db, session);
    await expect(deleteAccount(db, session)).rejects.toThrow(/already in progress/i);

    resolveFirst();
    await expect(firstDeletion).resolves.toBeUndefined();
  });
});
