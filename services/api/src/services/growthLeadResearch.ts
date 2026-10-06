import type { Queryable } from "../db/pg/client";
import * as leadsRepo from "../repositories/growthLeads";
import type { GrowthLead, PersonalizationFact } from "../repositories/growthLeads";
import * as campaignsRepo from "../repositories/growthCampaigns";
import * as auditRepo from "../repositories/growthAuditLog";
import { fetchSafePublicPage, extractPageText, extractSameOriginLinks, pickResearchLinks } from "../growthProviders/websiteFetch";
import { classifyLeadEvidence, LEAD_RESEARCH_SIGNAL_KEYS, type LeadResearchSignalKey, type LeadResearchSignalResult } from "../growthProviders/leadResearchAi";
import { GrowthProviderError } from "../growthProviders/types";

/**
 * Autonomous Growth Engine — evidence-grounded qualification (see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md).
 * Called from `growthLeads.ts`'s `autoQualifyGrowthLead`, immediately
 * after contact enrichment and immediately before scoring — the
 * smallest change to the existing pipeline: no new job type, no new
 * cron route, reusing `qualify_lead`'s own retry/lease mechanics for
 * "research should be retry-safe."
 *
 * Runs at most once per lead, ever, automatically — the guard is the
 * presence of `lead.enrichment.research` itself (same pattern
 * `growthContactEnrichment.ts` uses for its own one-shot check), which
 * is also the staleness/"don't repeatedly fetch" record: an admin who
 * wants fresh evidence re-gathered has to act explicitly (there is no
 * automatic re-research), matching "do not repeatedly fetch/research
 * unchanged leads unnecessarily."
 *
 * A failure anywhere in this pipeline (no website, fetch failure, AI
 * not configured, AI returned an invalid result) is recorded as a
 * `failureReason` and NEVER thrown — exactly like
 * `enrichGrowthLeadContactFromHunter`, a research failure must never
 * block qualification from proceeding; it just leaves those signals
 * "unknown," which is the explicit, intended "fail safely into manual
 * review rather than fabricating results" behavior.
 */

const MAX_PAGES = 5;
const MAX_TEXT_CHARS_PER_PAGE = 6000;
const RESEARCH_WALL_CLOCK_BUDGET_MS = 45_000;
const AUTOMATED_RESEARCH_SOURCE_TYPE = "automated_website_research";
const MAX_AUTOMATED_PERSONALIZATION_FACTS = 3;

/**
 * Only POSITIVE, sales-copy-safe signals ever become a personalization
 * fact — an exclusionary signal like `unrelatedIndustry` or
 * `noLongerOperating` is real evidence for scoring, but "I noticed your
 * business appears to be closed" is never something outreach copy should
 * reference.
 *
 * Ordered by how USEFUL a sales opener the evidence tends to read as,
 * not by scoring importance — found as a real quality issue in the
 * Phase 2.5 controlled run: Cleaning Services Group (no `strongProductFit`/
 * `residentialService` evidence — it's a legitimate commercial janitorial
 * business) had only `acceptsLeads`/`onlineEstimateForm` evidence
 * available, and both happened to be raw contact-form instructions
 * ("Use the form below, our phone number, or our email..."), which reads
 * fine as a factual quote but awkward as an "I noticed {fact}" opener.
 * `operatingBusiness`/`geographicFit` evidence for that SAME lead was a
 * much more natural, specific business fact ("...a national
 * organization with representation in over 40 states"), but the old
 * order never reached it because `acceptsLeads`/`onlineEstimateForm`
 * were checked first and already satisfied the cap.
 *
 * `strongProductFit` and `residentialService` evidence describes what
 * the business specifically DOES — the most naturally quotable kind of
 * fact — so they stay first. `operatingBusiness`/`geographicFit`
 * evidence is usually a concrete business detail (scale, history,
 * location) next. `acceptsLeads`/`onlineEstimateForm` evidence is
 * usually a raw contact mechanism description (a phone number, a form
 * name) — still real, still used when nothing else qualifies (a correct,
 * literal quote beats a generic non-personalized opener), but
 * deliberately last-resort rather than first-picked.
 */
const PERSONALIZATION_ELIGIBLE_SIGNAL_KEYS: readonly LeadResearchSignalKey[] = [
  "strongProductFit",
  "residentialService",
  "operatingBusiness",
  "geographicFit",
  "acceptsLeads",
  "onlineEstimateForm",
];

function confidenceToNumber(confidence: "high" | "medium" | "low" | undefined): number | undefined {
  if (confidence === "high") return 0.9;
  if (confidence === "medium") return 0.6;
  if (confidence === "low") return 0.3;
  return undefined;
}

/**
 * Turns real, evidence-backed research signals into the SAME
 * `PersonalizationFact` shape a manually-added fact already uses — see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md's
 * "Evidence feeds the existing personalization infrastructure". Never
 * fabricates: only a signal the classifier marked `true`, with real
 * evidence text and a sourceUrl this process actually fetched, becomes a
 * fact.
 */
function deriveAutomatedPersonalizationFacts(signals: Partial<Record<LeadResearchSignalKey, LeadResearchSignalResult>>, retrievedAt: string): PersonalizationFact[] {
  const facts: PersonalizationFact[] = [];
  for (const key of PERSONALIZATION_ELIGIBLE_SIGNAL_KEYS) {
    if (facts.length >= MAX_AUTOMATED_PERSONALIZATION_FACTS) break;
    const signal = signals[key];
    if (!signal || signal.value !== true) continue;
    facts.push({
      fact: signal.evidence,
      sourceType: AUTOMATED_RESEARCH_SOURCE_TYPE,
      sourceUrl: signal.sourceUrl,
      retrievedAt,
      confidence: confidenceToNumber(signal.confidence),
    });
  }
  return facts;
}

export interface GrowthLeadResearchRecord {
  attemptedAt: string;
  provider: string;
  pagesFetched: { url: string; retrievedAt: string }[];
  pagesFailed: { url: string; reason: string }[];
  signals: Partial<Record<LeadResearchSignalKey, LeadResearchSignalResult>>;
  businessDescription?: string;
  failureReason?: string;
}

export function getLeadResearchRecord(lead: GrowthLead): GrowthLeadResearchRecord | undefined {
  const research = (lead.enrichment as { research?: unknown } | undefined)?.research;
  if (!research || typeof research !== "object") return undefined;
  const record = research as Partial<GrowthLeadResearchRecord>;
  if (typeof record.attemptedAt !== "string" || typeof record.signals !== "object" || record.signals === null) return undefined;
  return record as GrowthLeadResearchRecord;
}

/**
 * Clears a lead's stored research record ONLY — never touches
 * `qualificationStatus`/`leadScore` itself (that stays the admin-gated
 * caller's explicit, separate decision; see
 * `refreshGrowthLeadResearchAdmin` in `growthLeads.ts`) and never
 * fabricates or re-fetches anything here. This is the one supported way
 * to make `researchGrowthLeadWebsite`'s one-shot guard (the presence of
 * `enrichment.research`) run again for a lead whose existing record is
 * known stale or was produced by a since-fixed bug — see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md's
 * "Intentionally deferred" note on research refresh. Automated
 * `personalizationFacts` entries this lead's PRIOR research run added
 * (tagged `sourceType: "automated_website_research"`) are removed along
 * with it, so a stale fact never lingers once the research backing it
 * has been invalidated; any manually-added facts are untouched.
 */
export async function invalidateGrowthLeadResearch(db: Queryable, leadId: string): Promise<GrowthLead | undefined> {
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) return undefined;
  const enrichment = { ...lead.enrichment };
  delete (enrichment as { research?: unknown }).research;
  const personalizationFacts = lead.personalizationFacts.filter((fact) => fact.sourceType !== AUTOMATED_RESEARCH_SOURCE_TYPE);
  const updated = await leadsRepo.updateGrowthLead(db, leadId, { enrichment, personalizationFacts });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_research_invalidated",
    targetType: "growth_lead",
    targetId: leadId,
  });
  return updated;
}

function toFetchableUrl(website: string | undefined, domain: string | undefined): string | undefined {
  const raw = website?.trim() || (domain ? domain.trim() : undefined);
  if (!raw) return undefined;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return new URL(withScheme).toString();
  } catch {
    return undefined;
  }
}

async function resolveTargetGeography(db: Queryable, lead: GrowthLead): Promise<string | undefined> {
  if (!lead.campaignId) return undefined;
  const campaign = await campaignsRepo.getGrowthCampaignById(db, lead.campaignId);
  return campaign?.discoveryLocation?.trim() || undefined;
}

async function recordResult(db: Queryable, lead: GrowthLead, research: GrowthLeadResearchRecord): Promise<void> {
  const updatedEnrichment = { ...lead.enrichment, research };
  const newFacts = deriveAutomatedPersonalizationFacts(research.signals, research.attemptedAt);
  const personalizationFacts = newFacts.length > 0 ? [...lead.personalizationFacts, ...newFacts] : undefined;
  await leadsRepo.updateGrowthLead(db, lead.id, { enrichment: updatedEnrichment, personalizationFacts });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_researched",
    targetType: "growth_lead",
    targetId: lead.id,
    details: {
      provider: research.provider,
      pagesFetched: research.pagesFetched.length,
      pagesFailed: research.pagesFailed.length,
      failureReason: research.failureReason,
    },
  });
}

export async function researchGrowthLeadWebsite(db: Queryable, leadId: string): Promise<void> {
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead || lead.leadType !== "sales") return;
  if (getLeadResearchRecord(lead)) return; // already researched once -- never re-fetch automatically.

  const startUrl = toFetchableUrl(lead.website, lead.domain);
  if (!startUrl) {
    await recordResult(db, lead, {
      attemptedAt: new Date().toISOString(),
      provider: "none",
      pagesFetched: [],
      pagesFailed: [],
      signals: {},
      failureReason: "No website or domain available to research.",
    });
    return;
  }

  const deadline = Date.now() + RESEARCH_WALL_CLOCK_BUDGET_MS;
  const pagesFetched: { url: string; retrievedAt: string }[] = [];
  const pagesFailed: { url: string; reason: string }[] = [];
  const pageTexts: { url: string; text: string }[] = [];

  let homepageBody: string | undefined;
  let homepageUrl: URL | undefined;
  try {
    const homepage = await fetchSafePublicPage(startUrl);
    homepageBody = homepage.body;
    homepageUrl = new URL(homepage.finalUrl);
    pageTexts.push({ url: homepage.finalUrl, text: extractPageText(homepage.body, MAX_TEXT_CHARS_PER_PAGE) });
    pagesFetched.push({ url: homepage.finalUrl, retrievedAt: new Date().toISOString() });
  } catch (err) {
    pagesFailed.push({ url: startUrl, reason: err instanceof Error ? err.message : "Unknown error." });
  }

  if (homepageBody && homepageUrl) {
    const links = extractSameOriginLinks(homepageBody, homepageUrl, 200);
    const candidateLinks = pickResearchLinks(links, MAX_PAGES - 1);
    for (const link of candidateLinks) {
      if (Date.now() > deadline) break;
      try {
        const page = await fetchSafePublicPage(link);
        pageTexts.push({ url: page.finalUrl, text: extractPageText(page.body, MAX_TEXT_CHARS_PER_PAGE) });
        pagesFetched.push({ url: page.finalUrl, retrievedAt: new Date().toISOString() });
      } catch (err) {
        pagesFailed.push({ url: link, reason: err instanceof Error ? err.message : "Unknown error." });
      }
    }
  }

  let signals: Partial<Record<LeadResearchSignalKey, LeadResearchSignalResult>> = {};
  let provider = "none";
  let businessDescription: string | undefined;
  let failureReason: string | undefined;

  if (pageTexts.length === 0) {
    failureReason = "Could not retrieve any pages from the website.";
  } else {
    try {
      const targetGeography = await resolveTargetGeography(db, lead);
      const result = await classifyLeadEvidence({
        companyName: lead.companyName,
        domain: lead.domain,
        targetGeography,
        pages: pageTexts,
      });
      signals = result.signals;
      provider = result.provider;
      businessDescription = result.businessDescription;
      if (provider === "none") {
        failureReason = "No research AI provider configured — signals left unknown pending manual review.";
      }
    } catch (err) {
      failureReason = err instanceof GrowthProviderError ? err.message : "Evidence classification failed.";
      console.error(`Growth Engine research: evidence classification failed for lead "${leadId}":`, err);
    }
  }

  await recordResult(db, lead, {
    attemptedAt: new Date().toISOString(),
    provider,
    pagesFetched,
    pagesFailed,
    signals,
    businessDescription,
    failureReason,
  });
}

export { LEAD_RESEARCH_SIGNAL_KEYS };
