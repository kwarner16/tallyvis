import { GrowthProviderError } from "./types";
import { hunterDiscoverCompanies } from "./hunterClient";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md, ADR adjustment #5 —
 * "Lead discovery must remain provider-driven"), extended in Phase 2
 * (ADR 0045) with a real Hunter.io implementation for SALES leads only.
 * `manualOnlyProvider` remains the only implementation for CREATOR
 * leads — Hunter's company-search data isn't the right fit for creator
 * discovery, and the brief explicitly says not to force it; creator
 * discovery stays a future, separate decision. CSV/paste import
 * (`services/growthImport.ts`) remains available regardless of which
 * provider is configured.
 */

export interface LeadDiscoveryCriteria {
  leadType: "sales" | "creator";
  keywords?: string[];
  location?: string;
  limit?: number;
}

export interface DiscoveredLeadCandidate {
  companyName?: string;
  contactName?: string;
  email?: string;
  website?: string;
  domain?: string;
  city?: string;
  state?: string;
  sourceUrl?: string;
  /** Provider/source metadata preserved on the lead so we always know where it originated (spec's own requirement). */
  source: string;
  sourceDetail?: Record<string, unknown>;
}

export interface LeadDiscoveryProvider {
  readonly name: string;
  discoverSalesLeads(criteria: LeadDiscoveryCriteria): Promise<DiscoveredLeadCandidate[]>;
  discoverCreatorLeads(criteria: LeadDiscoveryCriteria): Promise<DiscoveredLeadCandidate[]>;
}

const manualOnlyProvider: LeadDiscoveryProvider = {
  name: "manual",
  async discoverSalesLeads() {
    return [];
  },
  async discoverCreatorLeads() {
    return [];
  },
};

/**
 * Hunter Discover search for companies matching a free-text query
 * (e.g. "window cleaning") and an optional location (e.g.
 * "United States"). Returns bare company/domain candidates only — no
 * email, no contact name; `services/growthContactEnrichment.ts` finds
 * a real contact for the resulting lead separately, via Domain Search,
 * never guessed here.
 */
const hunterProvider: LeadDiscoveryProvider = {
  name: "hunter",
  async discoverSalesLeads(criteria) {
    const query = criteria.keywords?.join(" ") ?? "";
    if (!query.trim()) return [];
    const result = await hunterDiscoverCompanies(query, criteria.location, criteria.limit ?? 25);
    return result.companies.map((c) => ({
      companyName: c.organization,
      website: c.domain ? `https://${c.domain}` : undefined,
      domain: c.domain,
      state: undefined,
      source: "hunter",
      sourceDetail: { emailsCount: c.emailsCount, query, location: criteria.location },
    }));
  },
  async discoverCreatorLeads() {
    // Deliberately not implemented — see this file's own module
    // comment. Hunter's company-search data doesn't fit creator
    // discovery; that remains a separate, future decision.
    return [];
  },
};

/** The only place `LEAD_DISCOVERY_PROVIDER` is read. Every caller uses `discoverLeads` below, never a provider directly. */
function resolveLeadDiscoveryProvider(): LeadDiscoveryProvider {
  const selected = process.env.LEAD_DISCOVERY_PROVIDER?.trim() || "manual";
  if (selected === "manual") return manualOnlyProvider;
  if (selected === "hunter") return hunterProvider;
  throw new GrowthProviderError(
    `Unknown LEAD_DISCOVERY_PROVIDER "${selected}". Expected "manual" or "hunter".`,
    "not-configured",
  );
}

export function isDiscoveryAvailable(): boolean {
  return resolveLeadDiscoveryProvider().name !== "manual";
}

export async function discoverLeads(criteria: LeadDiscoveryCriteria): Promise<DiscoveredLeadCandidate[]> {
  const provider = resolveLeadDiscoveryProvider();
  return criteria.leadType === "sales" ? provider.discoverSalesLeads(criteria) : provider.discoverCreatorLeads(criteria);
}
