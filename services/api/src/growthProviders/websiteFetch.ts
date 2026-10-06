import { promises as dns } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { GrowthProviderError } from "./types";

/**
 * Autonomous Growth Engine — evidence-grounded qualification (see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md).
 * A small, deliberately conservative fetcher for a SINGLE public web
 * page, used only to gather qualification evidence from a Hunter-
 * discovered (or manually entered) lead's own company website —
 * never a general-purpose HTTP client, never used for anything else in
 * the codebase.
 *
 * SSRF protections (all enforced here, not just documented):
 * - Only `http`/`https` URLs are accepted — any other protocol
 *   (file:, data:, ftp:, gopher:, etc.) is refused immediately.
 * - The hostname is rejected outright if it is `localhost`, or ends in
 *   `.localhost`/`.local`/`.internal`.
 * - Every DNS answer for the hostname (not just the first) is checked
 *   against a private/loopback/link-local/reserved/multicast IPv4 and
 *   IPv6 range table; if ANY resolved address is private, the whole
 *   request is refused — a domain that resolves to a mix of public and
 *   private addresses is treated as unsafe rather than "pick the public
 *   one."
 * - The actual TCP connection is pinned to the SAME address that was
 *   just validated, via the `lookup` option Node's `http`/`https`
 *   `request()` accepts — this is what actually prevents a DNS-
 *   rebinding race (resolve a safe address, validate it, then have a
 *   second internal lookup at connect-time return something different).
 *   `fetch()` does not expose an equivalent hook, which is why this file
 *   uses the low-level `http`/`https` modules directly instead.
 * - Every redirect hop re-runs this ENTIRE pipeline from scratch
 *   (protocol check, hostname check, DNS validation, address pinning) —
 *   a redirect can never be used to reach an internal target that a
 *   direct request to it would have been refused for. Redirects are
 *   capped at `MAX_REDIRECTS`.
 * - The response is capped at `MAX_RESPONSE_BYTES`; the connection is
 *   destroyed the instant that's exceeded, never buffered further.
 * - Only a small allow-list of text content types is accepted —
 *   anything else (images, archives, executables, JSON APIs) is
 *   refused without reading the body.
 * - A hard per-request timeout (`REQUEST_TIMEOUT_MS`) bounds both
 *   connecting and the full response.
 *
 * Never bypasses robots directives, auth, CAPTCHAs, or rate limits —
 * this is a single plain GET with a normal, honestly-identifying
 * User-Agent; a site that blocks/challenges it is simply treated as
 * unreachable (a fetch failure), never worked around.
 */

export interface SafePageFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
}

const MAX_REDIRECTS = 2;
const MAX_RESPONSE_BYTES = 2_000_000;
const REQUEST_TIMEOUT_MS = 6_000;
const USER_AGENT = "TallyVisGrowthResearchBot/1.0 (+https://tallyvis.com; evidence gathering for lead qualification)";
const ALLOWED_CONTENT_TYPES = [/^text\/html/i, /^application\/xhtml\+xml/i, /^text\/plain/i];
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true; // malformed -- treat as unsafe
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // "this network"
  if (a === 10) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC6598 shared/CGN address space
  if (a === 192 && b === 0) return true; // IETF protocol assignments / benchmarking (192.0.0.0/24, 192.0.2.0/24 docs block falls here too)
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51) return true; // TEST-NET-2 (198.51.100.0/24) -- documentation-only
  if (a === 203 && b === 0) return true; // TEST-NET-3 (203.0.113.0/24) -- documentation-only
  if (a >= 224) return true; // multicast (224-239) + reserved (240-255)
  return false;
}

export function isPrivateIPv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase();
  if (ip === "::1" || ip === "::") return true;
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice("::ffff:".length);
    if (mapped.includes(".")) return isPrivateIPv4(mapped);
  }
  // fc00::/7 (unique local) and fe80::/10 (link-local) -- checked via the
  // first hex group, which is all that's needed for these two ranges.
  const firstGroup = ip.split(":")[0] ?? "";
  if (/^f[cd]/.test(firstGroup)) return true; // fc00::/7
  if (/^fe[89ab]/.test(firstGroup)) return true; // fe80::/10
  return false;
}

function isPrivateAddress(address: string, family: number): boolean {
  return family === 6 ? isPrivateIPv6(address) : isPrivateIPv4(address);
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal");
}

interface ResolvedAddress {
  address: string;
  family: number;
}

async function resolveSafeAddress(hostname: string): Promise<ResolvedAddress> {
  if (isLocalHostname(hostname)) {
    throw new GrowthProviderError(`Refusing to fetch "${hostname}": local/internal hostname.`, "invalid-input");
  }

  let results: { address: string; family: number }[];
  try {
    results = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new GrowthProviderError(`Could not resolve "${hostname}".`, "provider-error");
  }
  if (results.length === 0) {
    throw new GrowthProviderError(`"${hostname}" did not resolve to any address.`, "provider-error");
  }
  for (const result of results) {
    if (isPrivateAddress(result.address, result.family)) {
      throw new GrowthProviderError(`Refusing to fetch "${hostname}": resolves to a private/internal network address.`, "invalid-input");
    }
  }
  return results[0]!;
}

function fetchOnce(
  url: URL,
  pinned: ResolvedAddress,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? httpsRequest : httpRequest;

    const req = transport(
      {
        hostname: url.hostname,
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
        },
        // Pins the connection to the address already validated by
        // `resolveSafeAddress` -- see this file's module comment on why
        // a second, unvalidated lookup at connect time would reopen the
        // DNS-rebinding race.
        //
        // Node's own `net.Socket.connect` (which `http`/`https` `request()`
        // use under the hood) calls this hook itself, as part of its
        // "happy eyeballs" multi-address connection logic -- and it always
        // passes `{ all: true, ... }`, which per `dns.lookup`'s own contract
        // means the callback must be invoked as `(err, addresses[])` (an
        // ARRAY of `{address, family}`), not `(err, address, family)`. A
        // version of this hook that only ever called the singular form
        // (verified against a real hostname, not a literal-IP test URL --
        // Node skips calling `lookup` at all when the hostname is already
        // an IP, which is why no existing test caught this) made EVERY
        // real fetch fail with "Invalid IP address: undefined", since
        // Node's internals tried to read `.address`/`.family` off of
        // `pinned.address` (a string) as if it were an array entry.
        lookup: ((_hostname: string, options: unknown, callback: (err: Error | null, address: string | { address: string; family: number }[], family?: number) => void) => {
          const opts = typeof options === "function" ? undefined : (options as { all?: boolean } | undefined);
          const cb = typeof options === "function" ? (options as typeof callback) : callback;
          if (opts?.all) {
            cb(null, [{ address: pinned.address, family: pinned.family }]);
            return;
          }
          cb(null, pinned.address, pinned.family);
        }) as never,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_RESPONSE_BYTES) {
            req.destroy();
            reject(new GrowthProviderError(`Response from "${url.toString()}" exceeded the maximum allowed size.`, "invalid-input"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", (err) => reject(new GrowthProviderError(`Response stream error from "${url.toString()}": ${err.message}`, "provider-error")));
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new GrowthProviderError(`Request to "${url.toString()}" timed out.`, "provider-error"));
    });
    req.on("error", (err) => reject(new GrowthProviderError(`Could not reach "${url.toString()}": ${err.message}`, "provider-error")));
    req.end();
  });
}

function parseFetchableUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new GrowthProviderError(`"${rawUrl}" is not a valid URL.`, "invalid-input");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GrowthProviderError(`Refusing to fetch "${rawUrl}": only http/https URLs are allowed.`, "invalid-input");
  }
  return url;
}

type HopOutcome = { kind: "redirect"; nextUrl: URL } | { kind: "success"; result: SafePageFetchResult };

/** One GET + redirect/content-type/status decision, against an already-pinned address. No address validation happens here — both callers below are responsible for that themselves, each in a way appropriate to who's calling. */
async function fetchOneHop(url: URL, pinned: ResolvedAddress): Promise<HopOutcome> {
  const { status, headers, body } = await fetchOnce(url, pinned);

  if (REDIRECT_STATUSES.has(status)) {
    const location = headers.location;
    const locationHeader = Array.isArray(location) ? location[0] : location;
    if (!locationHeader) {
      throw new GrowthProviderError(`"${url.toString()}" redirected without a Location header.`, "provider-error");
    }
    let nextUrl: URL;
    try {
      nextUrl = new URL(locationHeader, url);
    } catch {
      throw new GrowthProviderError(`"${url.toString()}" redirected to an invalid URL.`, "provider-error");
    }
    return { kind: "redirect", nextUrl };
  }

  if (status < 200 || status >= 300) {
    throw new GrowthProviderError(`Server returned status ${status} for "${url.toString()}".`, "provider-error");
  }

  const contentTypeHeader = headers["content-type"];
  const contentType = String(Array.isArray(contentTypeHeader) ? contentTypeHeader[0] ?? "" : contentTypeHeader ?? "");
  if (!ALLOWED_CONTENT_TYPES.some((pattern) => pattern.test(contentType))) {
    throw new GrowthProviderError(`Unsupported content type "${contentType || "unknown"}" at "${url.toString()}".`, "invalid-input");
  }

  return { kind: "success", result: { finalUrl: url.toString(), status, contentType, body: body.toString("utf-8") } };
}

/**
 * The only function the rest of the codebase (`growthLeadResearch.ts`)
 * may call. Every hop — including every redirect target — re-runs the
 * full validation pipeline (protocol check, hostname-literal check,
 * fresh DNS resolution, private-address check) from scratch via
 * `resolveSafeAddress`.
 */
export async function fetchSafePublicPage(rawUrl: string, redirectsLeft: number = MAX_REDIRECTS): Promise<SafePageFetchResult> {
  const url = parseFetchableUrl(rawUrl);
  const pinned = await resolveSafeAddress(url.hostname);
  const outcome = await fetchOneHop(url, pinned);
  if (outcome.kind === "success") return outcome.result;
  if (redirectsLeft <= 0) {
    throw new GrowthProviderError(`Too many redirects fetching "${rawUrl}".`, "invalid-input");
  }
  return fetchSafePublicPage(outcome.nextUrl.toString(), redirectsLeft - 1);
}

/**
 * TEST-ONLY. Runs the exact same HTTP mechanics as `fetchSafePublicPage`
 * (redirect-following, content-type filtering, size limit, timeout) but
 * against a caller-supplied address instead of one resolved and
 * validated by `resolveSafeAddress` — necessary because this module's
 * own test suite has to run its fixture server on a loopback address,
 * which `resolveSafeAddress` correctly refuses on every real call. The
 * private/loopback/internal-address rejection itself is tested
 * separately, directly against `fetchSafePublicPage`, with no bypass of
 * any kind. Not exported from this package's public surface in spirit —
 * nothing outside this file's own test should ever import it.
 */
export async function fetchPageAtPinnedAddressForTests(
  rawUrl: string,
  pinnedAddress: string,
  pinnedFamily: number,
  redirectsLeft: number = MAX_REDIRECTS,
): Promise<SafePageFetchResult> {
  const url = parseFetchableUrl(rawUrl);
  const outcome = await fetchOneHop(url, { address: pinnedAddress, family: pinnedFamily });
  if (outcome.kind === "success") return outcome.result;
  if (redirectsLeft <= 0) {
    throw new GrowthProviderError(`Too many redirects fetching "${rawUrl}".`, "invalid-input");
  }
  return fetchPageAtPinnedAddressForTests(outcome.nextUrl.toString(), pinnedAddress, pinnedFamily, redirectsLeft - 1);
}

// ---------------------------------------------------------------------------
// Minimal, bounded HTML helpers -- not a general-purpose parser. Only used
// to (a) get readable text out of a fetched page for the AI evidence step,
// and (b) find a handful of same-origin "about/services/contact/quote"
// links from the homepage so research never has to crawl blindly.
// ---------------------------------------------------------------------------

export function extractPageText(html: string, maxChars: number): string {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, maxChars);
}

export interface ExtractedLink {
  href: string;
  text: string;
}

/** Same-origin links only -- a link to any other domain is never followed, which is what keeps this "read a few pages of THIS site," never a crawler that can wander off-site. */
export function extractSameOriginLinks(html: string, baseUrl: URL, maxLinks: number): ExtractedLink[] {
  const links: ExtractedLink[] = [];
  const pattern = /<a\s+[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while (links.length < maxLinks && (match = pattern.exec(html))) {
    const [, href, innerHtml] = match;
    if (!href) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (resolved.origin !== baseUrl.origin) continue;
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
    const text = (innerHtml ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    links.push({ href: resolved.toString(), text });
  }
  return links;
}

const RESEARCH_LINK_CATEGORIES: { key: string; pattern: RegExp }[] = [
  { key: "about", pattern: /about/i },
  { key: "services", pattern: /service/i },
  { key: "contact", pattern: /contact/i },
  { key: "quote", pattern: /quote|estimate|request.?a.?quote|get.?a.?quote|book/i },
];

/** Picks at most one link per category (about/services/contact/quote), never more than `maxCount` total -- the bound that keeps this from turning into a crawl. */
export function pickResearchLinks(links: ExtractedLink[], maxCount: number): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const category of RESEARCH_LINK_CATEGORIES) {
    if (picked.length >= maxCount) break;
    const match = links.find((link) => (category.pattern.test(link.href) || category.pattern.test(link.text)) && !seen.has(link.href));
    if (match) {
      picked.push(match.href);
      seen.add(match.href);
    }
  }
  return picked;
}
