import { GrowthProviderError } from "./types";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). A small,
 * low-level client for Hunter.io's documented v2 REST API — Discover
 * (company search), Domain Search (emails for a known domain), Email
 * Finder (name + domain -> likely email), Email Verifier. `HUNTER_API_KEY`
 * is read in exactly one place (`resolveHunterApiKey`, called by every
 * function below). Every response is parsed defensively: an unexpected
 * shape throws `GrowthProviderError("provider-error")` rather than
 * crashing or silently fabricating a result.
 *
 * Discover's request/response shapes below were corrected against a
 * real local Hunter.io Discover call during Shadow-mode diagnosis (the
 * original GET-based implementation always 404'd — see
 * docs/decisions/0045-growth-engine-phase-2-providers.md's incident
 * note). Domain Search and Email Verifier were cross-checked against
 * Hunter's own published documentation but NOT yet exercised against a
 * real account in this environment — verify those two before relying
 * on them beyond Shadow mode.
 */

const HUNTER_BASE_URL = "https://api.hunter.io/v2";

function resolveHunterApiKey(): string {
  const key = process.env.HUNTER_API_KEY?.trim();
  if (!key) {
    throw new GrowthProviderError("HUNTER_API_KEY is not set.", "not-configured");
  }
  return key;
}

async function hunterGet<T>(path: string, params: Record<string, string | number | undefined>, baseUrl: string = HUNTER_BASE_URL): Promise<T> {
  const apiKey = resolveHunterApiKey();
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  query.set("api_key", apiKey);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}?${query.toString()}`);
  } catch {
    throw new GrowthProviderError("Could not reach Hunter.io.", "provider-error");
  }

  if (response.status === 401 || response.status === 403) {
    throw new GrowthProviderError("Hunter.io rejected the API key.", "not-configured");
  }
  if (response.status === 429) {
    throw new GrowthProviderError("Hunter.io rate-limited this request.", "rate-limit");
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(`Hunter.io request failed (status ${response.status}): ${body}`);
    throw new GrowthProviderError(`Hunter.io returned an error (status ${response.status}).`, "provider-error");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new GrowthProviderError("Hunter.io returned a response that could not be parsed.", "provider-error");
  }
  return json as T;
}

/**
 * POST variant — Discover is the one Hunter v2 endpoint that takes its
 * parameters as a JSON body rather than query-string params (confirmed
 * directly against a real local Discover call during diagnosis: a GET
 * request to this path returns Hunter's own website 404 page, not a
 * JSON API error — see docs/decisions/0045-growth-engine-phase-2-providers.md's
 * incident note). `api_key` still goes on the URL, same as every GET
 * call above.
 */
async function hunterPost<T>(path: string, body: Record<string, unknown>, baseUrl: string = HUNTER_BASE_URL): Promise<T> {
  const apiKey = resolveHunterApiKey();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}?api_key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new GrowthProviderError("Could not reach Hunter.io.", "provider-error");
  }

  if (response.status === 401 || response.status === 403) {
    throw new GrowthProviderError("Hunter.io rejected the API key.", "not-configured");
  }
  if (response.status === 429) {
    throw new GrowthProviderError("Hunter.io rate-limited this request.", "rate-limit");
  }
  if (!response.ok) {
    const responseBody = await response.text().catch(() => "");
    console.error(`Hunter.io request failed (status ${response.status}): ${responseBody}`);
    throw new GrowthProviderError(`Hunter.io returned an error (status ${response.status}).`, "provider-error");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new GrowthProviderError("Hunter.io returned a response that could not be parsed.", "provider-error");
  }
  return json as T;
}

// ---------------------------------------------------------------------------
// Discover — company search by free-text query / location
// ---------------------------------------------------------------------------

export interface HunterDiscoverCompany {
  /** Hunter's own company/organization name — may be absent for a domain-only match. */
  organization?: string;
  domain?: string;
  emailsCount?: { personal?: number; generic?: number; total?: number };
}

export interface HunterDiscoverResult {
  companies: HunterDiscoverCompany[];
}

interface HunterDiscoverApiResponse {
  // Confirmed against the real API: `data` is DIRECTLY the array of
  // companies (not `data.companies`), and each entry has `domain`/
  // `organization`/`emails_count` — never `name`/`industry`/
  // `headquarters_location` (that object is a REQUEST filter shape,
  // never echoed back per-company in the response).
  data?: { domain?: string; organization?: string; emails_count?: { personal?: number; generic?: number; total?: number } }[];
}

/**
 * A short, explicit, conservative map from a few common free-text
 * location names to the ISO 3166-1 alpha-2 country code Hunter's
 * `headquarters_location.include[].country` filter actually requires.
 * Never guessed beyond this short list — an unrecognized location is
 * folded into the free-text `query` instead (see below) rather than
 * silently dropped or passed through as a filter value Hunter would
 * reject/ignore.
 */
const KNOWN_LOCATION_COUNTRY_CODES: Record<string, string> = {
  "united states": "US",
  usa: "US",
  us: "US",
  "united kingdom": "GB",
  uk: "GB",
  canada: "CA",
};

/**
 * `baseUrl` is a test-only override — see stripeProvider.test.ts's
 * identical pattern for why: a local fake HTTP server, never a mocked
 * `fetch`. `limit` is deliberately NEVER sent to Hunter — confirmed
 * directly against a real Discover call that custom `limit`/`offset`
 * pagination is a premium-plan-only feature (a non-premium key gets a
 * real `pagination_error` the moment ANY `limit` value is sent, even a
 * small one). Hunter's own un-paginated default already returns up to
 * 100 companies per call; we slice to the caller's requested `limit`
 * ourselves afterward, which works identically regardless of plan tier.
 */
export async function hunterDiscoverCompanies(query: string, location: string | undefined, limit: number, baseUrl?: string): Promise<HunterDiscoverResult> {
  const countryCode = location ? KNOWN_LOCATION_COUNTRY_CODES[location.trim().toLowerCase()] : undefined;
  const body: Record<string, unknown> = {
    query: countryCode || !location ? query : `${query} ${location}`,
  };
  if (countryCode) {
    body.headquarters_location = { include: [{ country: countryCode }] };
  }

  const json = await hunterPost<HunterDiscoverApiResponse>("/discover", body, baseUrl);
  const companies = json.data;
  if (!Array.isArray(companies)) {
    throw new GrowthProviderError("Hunter.io Discover returned an unexpected response shape.", "provider-error");
  }
  return {
    // Filter for a usable domain FIRST, then slice to `limit` -- so an
    // invalid entry appearing early in Hunter's own ordering can never
    // cause the caller to receive fewer than `limit` valid candidates
    // when more were actually available.
    companies: companies
      .map((c) => ({ organization: c.organization, domain: c.domain, emailsCount: c.emails_count }))
      .filter((c) => Boolean(c.domain))
      .slice(0, limit),
  };
}

// ---------------------------------------------------------------------------
// Domain Search — contacts for a known domain
// ---------------------------------------------------------------------------

export interface HunterContact {
  email: string;
  firstName?: string;
  lastName?: string;
  position?: string;
  seniority?: string;
  department?: string;
  type?: string;
  confidence?: number;
}

interface HunterDomainSearchApiResponse {
  data?: {
    emails?: {
      value?: string;
      first_name?: string;
      last_name?: string;
      position?: string;
      seniority?: string;
      department?: string;
      type?: string;
      confidence?: number;
    }[];
  };
}

export async function hunterDomainSearch(domain: string, limit: number, baseUrl?: string): Promise<HunterContact[]> {
  const json = await hunterGet<HunterDomainSearchApiResponse>("/domain-search", { domain, limit }, baseUrl);
  const emails = json.data?.emails;
  if (!Array.isArray(emails)) {
    throw new GrowthProviderError("Hunter.io Domain Search returned an unexpected response shape.", "provider-error");
  }
  return emails
    .filter((e): e is typeof e & { value: string } => typeof e.value === "string" && e.value.length > 0)
    .map((e) => ({
      email: e.value,
      firstName: e.first_name,
      lastName: e.last_name,
      position: e.position,
      seniority: e.seniority,
      department: e.department,
      type: e.type,
      confidence: e.confidence,
    }));
}

// ---------------------------------------------------------------------------
// Email Finder — name + domain -> likely email
// ---------------------------------------------------------------------------

interface HunterEmailFinderApiResponse {
  data?: { email?: string; score?: number };
}

export async function hunterFindEmail(domain: string, firstName: string, lastName: string, baseUrl?: string): Promise<{ email: string; confidence?: number } | undefined> {
  const json = await hunterGet<HunterEmailFinderApiResponse>("/email-finder", { domain, first_name: firstName, last_name: lastName }, baseUrl);
  if (!json.data?.email) return undefined;
  return { email: json.data.email, confidence: json.data.score };
}

// ---------------------------------------------------------------------------
// Email Verifier
// ---------------------------------------------------------------------------

export type HunterVerifierStatus = "valid" | "invalid" | "accept_all" | "webmail" | "disposable" | "unknown";

interface HunterVerifierApiResponse {
  data?: { status?: string; result?: string; score?: number };
}

export async function hunterVerifyEmail(email: string, baseUrl?: string): Promise<{ status: HunterVerifierStatus; score?: number }> {
  const json = await hunterGet<HunterVerifierApiResponse>("/email-verifier", { email }, baseUrl);
  const status = json.data?.status;
  const knownStatuses: readonly string[] = ["valid", "invalid", "accept_all", "webmail", "disposable", "unknown"];
  if (typeof status !== "string" || !knownStatuses.includes(status)) {
    return { status: "unknown", score: json.data?.score };
  }
  return { status: status as HunterVerifierStatus, score: json.data?.score };
}
