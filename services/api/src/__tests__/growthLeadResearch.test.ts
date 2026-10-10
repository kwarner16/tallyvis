import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { setUserIsAdmin } from "../repositories/users";
import { createGrowthLeadAdmin, autoQualifyGrowthLead } from "../services/growthLeads";
import * as leadsRepo from "../repositories/growthLeads";
import { researchGrowthLeadWebsite, getLeadResearchRecord } from "../services/growthLeadResearch";
import { fetchSafePublicPage } from "../growthProviders/websiteFetch";
import { classifyLeadEvidence } from "../growthProviders/leadResearchAi";
import { GrowthProviderError } from "../growthProviders/types";

/**
 * Autonomous Growth Engine — evidence-grounded qualification (see
 * docs/decisions/0046-growth-engine-evidence-grounded-qualification.md).
 *
 * The orchestration layer (`researchGrowthLeadWebsite`) is tested here
 * against a real Postgres test database, with the two external-facing
 * provider calls (`fetchSafePublicPage`, `classifyLeadEvidence`) mocked
 * at the module boundary -- the SSRF/HTTP mechanics of the first and the
 * schema-validation/prompt-construction logic of the second each already
 * have their own dedicated, un-mocked test files
 * (`growthWebsiteFetch.test.ts`, `growthLeadResearchAi.test.ts`). This
 * file is about the ORCHESTRATION: idempotency, failure handling, and
 * the resulting evidence/scoring/personalization integration.
 */

vi.mock("../growthProviders/websiteFetch", () => ({
  fetchSafePublicPage: vi.fn(),
  extractPageText: (html: string) => html,
  extractSameOriginLinks: () => [],
  pickResearchLinks: () => [],
}));

vi.mock("../growthProviders/leadResearchAi", () => ({
  classifyLeadEvidence: vi.fn(),
  LEAD_RESEARCH_SIGNAL_KEYS: [
    "operatingBusiness",
    "residentialService",
    "acceptsLeads",
    "onlineEstimateForm",
    "geographicFit",
    "wrongGeography",
    "strongProductFit",
    "unrelatedIndustry",
    "noLongerOperating",
  ],
}));

const mockedFetch = vi.mocked(fetchSafePublicPage);
const mockedClassify = vi.mocked(classifyLeadEvidence);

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

function unknownSignals() {
  return {
    operatingBusiness: { value: "unknown" as const },
    residentialService: { value: "unknown" as const },
    acceptsLeads: { value: "unknown" as const },
    onlineEstimateForm: { value: "unknown" as const },
    geographicFit: { value: "unknown" as const },
    wrongGeography: { value: "unknown" as const },
    strongProductFit: { value: "unknown" as const },
    unrelatedIndustry: { value: "unknown" as const },
    noLongerOperating: { value: "unknown" as const },
  };
}

beforeEach(() => {
  mockedFetch.mockReset();
  mockedClassify.mockReset();
});

describe("researchGrowthLeadWebsite -- no website/domain", () => {
  it("records a failure reason and never calls the fetcher or classifier", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "No Site Co", email: "nosite@example.com" });

    await researchGrowthLeadWebsite(db, lead.id);

    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    const record = getLeadResearchRecord(updated!);
    expect(record?.failureReason).toMatch(/no website or domain/i);
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(mockedClassify).not.toHaveBeenCalled();
  });
});

describe("researchGrowthLeadWebsite -- fetch failure", () => {
  it("records a failure reason and never calls the classifier when every page fetch fails", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Unreachable Co", website: "https://unreachable.example.com" });

    mockedFetch.mockRejectedValue(new GrowthProviderError("Could not reach it.", "provider-error"));

    await researchGrowthLeadWebsite(db, lead.id);

    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    const record = getLeadResearchRecord(updated!);
    expect(record?.pagesFetched).toHaveLength(0);
    expect(record?.failureReason).toMatch(/could not retrieve any pages/i);
    expect(mockedClassify).not.toHaveBeenCalled();
  });
});

describe("researchGrowthLeadWebsite -- classifier failure", () => {
  it("fails safely into an empty signal set without throwing", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Flaky AI Co", website: "https://flaky-ai.example.com" });

    mockedFetch.mockResolvedValue({ finalUrl: "https://flaky-ai.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockRejectedValue(new GrowthProviderError("The research AI provider is rate-limiting requests.", "rate-limit"));

    await expect(researchGrowthLeadWebsite(db, lead.id)).resolves.toBeUndefined();

    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    const record = getLeadResearchRecord(updated!);
    expect(record?.signals).toEqual({});
    expect(record?.failureReason).toMatch(/rate-limiting/i);
  });
});

describe("researchGrowthLeadWebsite -- successful classification", () => {
  it("records positive signals, turns only the positive ones into personalization facts, and never a negative one", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Acme Window Cleaning", website: "https://acme-windows.example.com" });

    mockedFetch.mockResolvedValue({
      finalUrl: "https://acme-windows.example.com/",
      status: 200,
      contentType: "text/html",
      body: "<html>We offer residential window cleaning. Get a free quote today.</html>",
    });
    mockedClassify.mockResolvedValue({
      provider: "anthropic",
      businessDescription: "A residential window cleaning company.",
      signals: {
        ...unknownSignals(),
        strongProductFit: { value: true, evidence: "We offer residential window cleaning.", sourceUrl: "https://acme-windows.example.com/", confidence: "high" },
        onlineEstimateForm: { value: true, evidence: "Get a free quote today.", sourceUrl: "https://acme-windows.example.com/", confidence: "medium" },
        unrelatedIndustry: { value: false, evidence: "This is a cleaning business.", sourceUrl: "https://acme-windows.example.com/" },
      },
    });

    await researchGrowthLeadWebsite(db, lead.id);

    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    const record = getLeadResearchRecord(updated!);
    expect(record?.pagesFetched).toHaveLength(1);
    expect(record?.signals.strongProductFit).toMatchObject({ value: true });

    expect(updated!.personalizationFacts).toHaveLength(2);
    for (const fact of updated!.personalizationFacts) {
      expect(fact.sourceType).toBe("automated_website_research");
      expect(fact.sourceUrl).toBe("https://acme-windows.example.com/");
    }
    expect(updated!.personalizationFacts.some((f) => f.fact.includes("unrelated"))).toBe(false);
  });

  it("prefers a distinctive business fact over a generic contact-form instruction for personalization, when both are available (Cleaning Services Group regression)", async () => {
    // Reproduces the real quality issue found in the Phase 2.5 controlled
    // run: a commercial (not residential) cleaning business has no
    // strongProductFit/residentialService evidence, but DOES have a
    // distinctive operatingBusiness/geographicFit fact available. The
    // only available evidence must never be the generic "use the form
    // below" contact instruction when a better fact exists.
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Cleaning Services Group", website: "https://csginc.example.com" });

    mockedFetch.mockResolvedValue({ finalUrl: "https://csginc.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockResolvedValue({
      provider: "anthropic",
      signals: {
        ...unknownSignals(),
        operatingBusiness: {
          value: true,
          evidence: "CSG has grown from a small start-up operation to a national organization with representation in over 40 states.",
          sourceUrl: "https://csginc.example.com/",
          confidence: "high",
        },
        geographicFit: {
          value: true,
          evidence: "Headquartered at 230 North Street, Danvers, MA 01923, with representation in over 40 states.",
          sourceUrl: "https://csginc.example.com/",
          confidence: "high",
        },
        acceptsLeads: {
          value: true,
          evidence: "Use the form below, our phone number, or our email to receive a response from one of our team members! ... 24/7 Phone: 800-683-6572",
          sourceUrl: "https://csginc.example.com/contact-us-csg",
          confidence: "high",
        },
        onlineEstimateForm: {
          value: true,
          evidence: "Need janitorial or other professional services? Use the form below...",
          sourceUrl: "https://csginc.example.com/request-a-quote",
          confidence: "high",
        },
        residentialService: { value: false, evidence: "Industries served are all commercial/industrial.", sourceUrl: "https://csginc.example.com/" },
        strongProductFit: { value: false, evidence: "Core business is commercial janitorial, not residential window cleaning.", sourceUrl: "https://csginc.example.com/" },
      },
    });

    await researchGrowthLeadWebsite(db, lead.id);

    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updated!.personalizationFacts.length).toBeGreaterThan(0);
    // The FIRST (most prominent) personalization fact must be a real
    // business fact, never the generic "use the form below" quote --
    // even though that evidence is factually accurate and was available.
    expect(updated!.personalizationFacts[0]!.fact).not.toMatch(/use the form below/i);
    expect(updated!.personalizationFacts[0]!.fact).toMatch(/40 states|Danvers/);
  });

  it("never runs research a second time for the same lead (idempotent/one-shot)", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Once Co", website: "https://once.example.com" });

    mockedFetch.mockResolvedValue({ finalUrl: "https://once.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockResolvedValue({ provider: "anthropic", signals: unknownSignals() });

    await researchGrowthLeadWebsite(db, lead.id);
    expect(mockedFetch).toHaveBeenCalledTimes(1);

    await researchGrowthLeadWebsite(db, lead.id);
    expect(mockedFetch).toHaveBeenCalledTimes(1); // still 1 -- no re-fetch.
  });
});

describe("autoQualifyGrowthLead -- research signals feed the deterministic scorer", () => {
  it("scores a lead higher when research finds real positive evidence, without lowering any threshold", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, {
      leadType: "sales",
      companyName: "Great Fit Window Co",
      email: "contact@great-fit.example.com",
      website: "https://great-fit.example.com",
    });

    mockedFetch.mockResolvedValue({ finalUrl: "https://great-fit.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockResolvedValue({
      provider: "anthropic",
      signals: {
        ...unknownSignals(),
        operatingBusiness: { value: true, evidence: "Currently serving customers.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
        residentialService: { value: true, evidence: "We clean homeowners' windows.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
        acceptsLeads: { value: true, evidence: "Call us for a free quote.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
        onlineEstimateForm: { value: true, evidence: "Request an estimate online.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
        geographicFit: { value: true, evidence: "Serving the Austin, TX area.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
        strongProductFit: { value: true, evidence: "Residential window cleaning is our core service.", sourceUrl: "https://great-fit.example.com/", confidence: "high" },
      },
    });

    await autoQualifyGrowthLead(db, lead.id);
    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updated!.leadScore).toBeGreaterThanOrEqual(65); // qualifiedMin, unchanged.
    expect(["qualified", "high_priority"]).toContain(updated!.qualificationStatus);
  });

  it("scores a lead with evidence of being in the wrong industry low, via the same negative-signal mechanism a human reviewer already had", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, {
      leadType: "sales",
      companyName: "Totally Unrelated Software Co",
      email: "contact@unrelated.example.com",
      website: "https://unrelated.example.com",
    });

    mockedFetch.mockResolvedValue({ finalUrl: "https://unrelated.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockResolvedValue({
      provider: "anthropic",
      signals: {
        ...unknownSignals(),
        unrelatedIndustry: { value: true, evidence: "We build enterprise SaaS for logistics companies.", sourceUrl: "https://unrelated.example.com/", confidence: "high" },
      },
    });

    await autoQualifyGrowthLead(db, lead.id);
    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updated!.qualificationStatus).toBe("rejected");
    expect(updated!.personalizationFacts).toHaveLength(0); // the negative signal must never become outreach copy.
  });

  it("leaves a lead with insufficient evidence (everything unknown) no better off than before research existed", async () => {
    const { db, session } = await newAdmin();
    const lead = await createGrowthLeadAdmin(db, session, {
      leadType: "sales",
      companyName: "Ambiguous Co",
      email: "contact@ambiguous.example.com",
      website: "https://ambiguous.example.com",
    });

    mockedFetch.mockResolvedValue({ finalUrl: "https://ambiguous.example.com/", status: 200, contentType: "text/html", body: "<html>hi</html>" });
    mockedClassify.mockResolvedValue({ provider: "anthropic", signals: unknownSignals() });

    await autoQualifyGrowthLead(db, lead.id);
    const updated = await leadsRepo.getGrowthLeadById(db, lead.id);
    // workingWebsite (+15) + relevantEmail (+10) only -- matches the real
    // controlled-sample finding that started this phase (score 25).
    expect(updated!.leadScore).toBe(25);
    expect(updated!.qualificationStatus).toBe("rejected");
  });
});
