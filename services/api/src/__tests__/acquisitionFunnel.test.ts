import { describe, expect, it } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { createQuote, createQuotePublic } from "../services/quotes";
import { getAcquisitionOverview } from "../services/acquisitionOverview";
import type { PendingQuotePhoto } from "../services/quotePhotos";

const getDb = useTestDb();

/**
 * The closed acquisition feedback loop (integration/autonomous-growth,
 * merging feature/self-serve-activation and feature/seo-growth-engine):
 * a business signs up with a marketing source attributed, then activates
 * via a real public-estimator quote submission, and the admin acquisition
 * overview reports that business as activated under the correct source.
 * This is the one new behavior integration itself was responsible for —
 * neither source branch could test it alone, since each lacked the
 * other's schema.
 */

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

describe("combined funnel: source attribution -> public activation -> admin acquisition overview", () => {
  it("counts a business as activated under its attributed source once it submits a real public-estimator quote", async () => {
    const db = getDb();
    const { session } = await signUp(
      db,
      { businessName: "Sparkle Windows", ownerEmail: "owner@sparkle.example", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "creator-outreach" },
    );

    await createQuotePublic(db, session.businessId, sampleQuoteInput());

    const overview = await getAcquisitionOverview(db, session);
    const row = overview.bySource.find((r) => r.source === "creator-outreach");
    expect(row).toBeDefined();
    expect(row!.businesses).toBe(1);
    expect(row!.activatedBusinesses).toBe(1);
    expect(row!.activationRate).toBe(1);
    expect(overview.totalActivatedBusinesses).toBe(1);
  });

  it("does NOT count a business as activated when it only ever submits a manual dashboard quote", async () => {
    const db = getDb();
    const { session } = await signUp(
      db,
      { businessName: "Still Window Co", ownerEmail: "owner@stillwindow.example", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "creator-outreach" },
    );

    await createQuote(db, session, sampleQuoteInput());

    const overview = await getAcquisitionOverview(db, session);
    const row = overview.bySource.find((r) => r.source === "creator-outreach");
    expect(row).toBeDefined();
    expect(row!.businesses).toBe(1);
    expect(row!.activatedBusinesses).toBe(0);
    expect(row!.activationRate).toBe(0);
  });

  it("never attributes one business's activation to a different business's source", async () => {
    const db = getDb();
    const { session: attributed } = await signUp(
      db,
      { businessName: "Attributed Co", ownerEmail: "owner@attributed.example", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "cold-email" },
    );
    // No pendingAcquisition passed — still gets its own "direct" row (see
    // attributeAcquisition's "ALWAYS writes a row" contract), but that
    // row and its activation must never bleed into "cold-email"'s counts.
    const { session: direct } = await signUp(db, {
      businessName: "Direct Co",
      ownerEmail: "owner@direct.example",
      password: "correct-horse-battery",
    });

    await createQuotePublic(db, direct.businessId, sampleQuoteInput());

    const overview = await getAcquisitionOverview(db, attributed);
    const coldEmailRow = overview.bySource.find((r) => r.source === "cold-email");
    const directRow = overview.bySource.find((r) => r.source === "direct");

    expect(coldEmailRow).toBeDefined();
    expect(coldEmailRow!.businesses).toBe(1);
    expect(coldEmailRow!.activatedBusinesses).toBe(0);

    expect(directRow).toBeDefined();
    expect(directRow!.businesses).toBe(1);
    expect(directRow!.activatedBusinesses).toBe(1);

    expect(overview.totalAttributedBusinesses).toBe(2);
    expect(overview.totalActivatedBusinesses).toBe(1);
  });

  it("reports a real 0, never a fabricated or NaN rate, for a source with no activated businesses yet", async () => {
    const db = getDb();
    const { session } = await signUp(db, {
      businessName: "Unactivated Direct Co",
      ownerEmail: "owner@unactivateddirect.example",
      password: "correct-horse-battery",
    });

    const overview = await getAcquisitionOverview(db, session);
    const row = overview.bySource.find((r) => r.source === "direct");
    expect(row).toBeDefined();
    expect(row!.businesses).toBe(1);
    expect(row!.activatedBusinesses).toBe(0);
    expect(row!.activationRate).toBe(0);
    expect(overview.totalActivatedBusinesses).toBe(0);
  });
});
