import { describe, expect, it } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { getActivationStatus } from "../services/activation";
import { getCurrentBusiness, resolveEmbedBusiness } from "../services/business";
import { createQuote, createQuotePublic } from "../services/quotes";
import { upsertSubscription } from "../repositories/subscriptions";
import type { PendingQuotePhoto } from "../services/quotePhotos";

const getDb = useTestDb();

/**
 * Activation must represent a REAL public-estimator submission, not
 * merely "some quote exists" (see
 * docs/decisions/0043-self-serve-activation-foundation.md's "Causal
 * activation" addendum). `createQuotePublic` is the one and only writer
 * of `Business.activatedAt` — these tests exercise that function
 * directly, the same way the real `/embed/[id]` → `/estimate/*` wizard
 * does, rather than reaching into internals.
 */

async function setUp() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Sparkle Windows",
    ownerEmail: "owner@sparkle.example",
    password: "correct-horse-battery",
  });
  return { db, session };
}

const sampleQuoteInput = () => ({
  customer: { name: "Jordan Rivera", email: "jordan@example.com", phone: "(555) 000-1111" },
  property: { propertyType: "single-family" as const, stories: 2, address: "1 Test St" },
  servicePreferences: {
    interiorCleaning: false,
    screens: true,
    tracks: false,
    hardWaterTreatment: "unsure" as const,
  },
  notes: "",
  photos: [] as PendingQuotePhoto[],
  analysis: {
    characteristics: {
      vertical: "window-cleaning" as const,
      windowCount: 18,
      windowType: "double-hung" as const,
      paneCount: 0,
      stories: 2,
      screens: 6,
      tracks: 0,
      accessibility: "moderate" as const,
      condition: "good" as const,
      hardWaterStaining: false,
      estimatedLaborHours: 2.2,
      interiorCleaning: false,
    },
    metadata: { confidence: "high" as const },
  },
});

describe("activation requires a real public-estimator submission", () => {
  it("a manual dashboard quote (createQuote) does NOT activate the business", async () => {
    const { db, session } = await setUp();
    await createQuote(db, session, sampleQuoteInput());

    const status = await getActivationStatus(db, session);
    expect(status.isActivated).toBe(false);
    expect(status.activatedAt).toBeUndefined();
  });

  it("the embed resolving (without any quote) does NOT activate the business", async () => {
    const { db, session } = await setUp();
    const business = await getCurrentBusiness(db, session);
    await resolveEmbedBusiness(db, business.publicEmbedId);

    const status = await getActivationStatus(db, session);
    expect(status.isActivated).toBe(false);
    expect(status.activatedAt).toBeUndefined();
  });

  it("an unrelated embed load plus an unrelated manual quote together still do NOT activate — the exact false-positive the prior definition had", async () => {
    const { db, session } = await setUp();
    const business = await getCurrentBusiness(db, session);
    await resolveEmbedBusiness(db, business.publicEmbedId);
    await createQuote(db, session, sampleQuoteInput());

    const status = await getActivationStatus(db, session);
    expect(status.embedEverLoaded).toBe(true);
    expect(status.isActivated).toBe(false);
    expect(status.activatedAt).toBeUndefined();
  });

  it("a real public-estimator submission (createQuotePublic) activates the business exactly once", async () => {
    const { db, session } = await setUp();
    await createQuotePublic(db, session.businessId, sampleQuoteInput());

    const status = await getActivationStatus(db, session);
    expect(status.isActivated).toBe(true);
    expect(status.activatedAt).toBeDefined();
  });

  it("repeat public submissions do not move or rewrite activatedAt", async () => {
    const { db, session } = await setUp();
    await createQuotePublic(db, session.businessId, sampleQuoteInput());
    const first = await getActivationStatus(db, session);

    await createQuotePublic(db, session.businessId, sampleQuoteInput());
    const second = await getActivationStatus(db, session);

    expect(second.activatedAt).toBe(first.activatedAt);
  });

  it("activates with every optional onboarding item still incomplete — no plan, no pricing edit, no branding", async () => {
    const { db, session } = await setUp();
    await createQuotePublic(db, session.businessId, sampleQuoteInput());

    const status = await getActivationStatus(db, session);
    expect(status.planChosen).toBe(false);
    expect(status.pricingCustomized).toBe(false);
    expect(status.estimatorBranded).toBe(false);
    expect(status.isActivated).toBe(true);
  });

  it("is scoped to the submitting business, never a different tenant", async () => {
    const { db, session: businessA } = await setUp();
    const { session: businessB } = await signUp(db, {
      businessName: "Other Business",
      ownerEmail: "owner@other.example",
      password: "correct-horse-battery",
    });

    await createQuotePublic(db, businessA.businessId, sampleQuoteInput());

    expect((await getActivationStatus(db, businessA)).isActivated).toBe(true);
    expect((await getActivationStatus(db, businessB)).isActivated).toBe(false);
  });

  it("a public submission for business A can never be attributed to business B even by businessId collision attempts", async () => {
    const { db, session: businessA } = await setUp();
    const { session: businessB } = await signUp(db, {
      businessName: "Other Business",
      ownerEmail: "owner@other.example",
      password: "correct-horse-battery",
    });

    // The public estimator's trust boundary: `businessId` is always
    // server-resolved from a validated embed id upstream of this call
    // (see `resolveEmbedBusiness`), never client-supplied — this test
    // confirms the write itself is correctly scoped by whatever id is
    // passed, with no cross-tenant leakage, independent of that
    // upstream resolution.
    await createQuotePublic(db, businessB.businessId, sampleQuoteInput());

    expect((await getActivationStatus(db, businessB)).isActivated).toBe(true);
    expect((await getActivationStatus(db, businessA)).isActivated).toBe(false);
  });

  it("does not change quote creation's own return value or behavior", async () => {
    const { db, session } = await setUp();
    const quote = await createQuotePublic(db, session.businessId, sampleQuoteInput());

    expect(quote.id).toBeDefined();
    expect(quote.businessId).toBe(session.businessId);
    expect(quote.estimate.total).toBeGreaterThan(0);
  });

  it("still succeeds (quote creation unaffected) even for a business with no subscription row at all", async () => {
    const { db, session } = await setUp();
    // No upsertSubscription call — legacy/no-subscription access, per
    // hasProductAccess's own documented behavior.
    const quote = await createQuotePublic(db, session.businessId, sampleQuoteInput());
    expect(quote.id).toBeDefined();
    expect((await getActivationStatus(db, session)).isActivated).toBe(true);
  });

  it("activates regardless of plan status (trialing, active, or none)", async () => {
    const { db, session } = await setUp();
    await upsertSubscription(db, session.businessId, { planId: "starter", status: "active" });
    await createQuotePublic(db, session.businessId, sampleQuoteInput());

    expect((await getActivationStatus(db, session)).isActivated).toBe(true);
  });
});
