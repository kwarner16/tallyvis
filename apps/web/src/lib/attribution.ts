import { APP_URL } from "./urls";

/**
 * Marketing acquisition attribution — the apps/web (tallyvis.com) half of
 * the SEO Growth Engine's measurement foundation (see
 * docs/decisions/0048-acquisition-attribution.md). Pure, DOM-free logic
 * lives here so it's unit-testable without a browser; `AttributionCapture.tsx`
 * is the thin, untested-by-design wiring that calls into this from actual
 * `window`/`document`/`localStorage` access.
 *
 * Deliberately NOT shared with services/api: classification (`source`)
 * happens server-side, once, from whatever raw signals actually arrive —
 * this module only ever captures and transports raw signals, never
 * decides what they mean.
 */

export const FIRST_TOUCH_STORAGE_KEY = "tv_first_touch";
const MAX_FIELD_LENGTH = 120;
const UTM_PARAM_NAMES = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

export interface FirstTouchRecord {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referrerHost?: string;
  landingPath: string;
  firstTouchAt: string;
}

function truncate(value: string): string {
  return value.trim().slice(0, MAX_FIELD_LENGTH);
}

function cleanOrUndefined(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = truncate(value);
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Reads whatever first-touch signals are available on the CURRENT page
 * load. Only meaningful at the moment of a visitor's actual first
 * pageview — see `loadOrCaptureFirstTouch` for why this is only ever
 * written once, not refreshed on every subsequent page.
 */
export function readCurrentPageSignals(params: {
  search: string;
  referrer: string;
  pathname: string;
  ownHostnames: string[];
}): FirstTouchRecord {
  const searchParams = new URLSearchParams(params.search);
  const utm: Record<string, string | undefined> = {};
  for (const name of UTM_PARAM_NAMES) {
    utm[name] = cleanOrUndefined(searchParams.get(name));
  }

  let referrerHost: string | undefined;
  if (params.referrer) {
    try {
      const referrerUrl = new URL(params.referrer);
      if (!params.ownHostnames.includes(referrerUrl.hostname)) {
        referrerHost = cleanOrUndefined(referrerUrl.hostname);
      }
    } catch {
      referrerHost = undefined;
    }
  }

  return {
    utmSource: utm.utm_source,
    utmMedium: utm.utm_medium,
    utmCampaign: utm.utm_campaign,
    utmContent: utm.utm_content,
    utmTerm: utm.utm_term,
    referrerHost,
    landingPath: truncate(params.pathname || "/"),
    firstTouchAt: new Date().toISOString(),
  };
}

/** Narrow interface so this stays testable with a plain in-memory object instead of real `localStorage`. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * First-touch-wins: if ANY record (even a bare "direct" one, with no
 * recoverable signals) already exists, it is returned unchanged and never
 * overwritten — this is what makes "a later direct visit can't clobber an
 * earlier organic one" true. Only ever writes once per browser.
 */
export function loadOrCaptureFirstTouch(store: KeyValueStore, currentPageSignals: FirstTouchRecord): FirstTouchRecord {
  const existingRaw = store.getItem(FIRST_TOUCH_STORAGE_KEY);
  if (existingRaw) {
    try {
      return JSON.parse(existingRaw) as FirstTouchRecord;
    } catch {
      // Corrupted value (hand-edited, truncated by a storage quota, etc.)
      // — fall through and recapture rather than trusting garbage.
    }
  }
  store.setItem(FIRST_TOUCH_STORAGE_KEY, JSON.stringify(currentPageSignals));
  return currentPageSignals;
}

const ATTRIBUTION_PARAM_PREFIX = "tva_";

/**
 * Appends the stored first-touch record onto an outbound link's query
 * string as `tva_*` params — the one mechanism that carries attribution
 * across the tallyvis.com → app.tallyvis.com domain boundary (see the
 * ADR's "Organic search detection"/cross-domain section for why no
 * shared-domain cookie is used here, consistent with
 * docs/decisions/0040's identical choice for referral attribution).
 * `tva_` prefix avoids any collision with real `utm_*` params that might
 * already be on the destination URL. Every value is already bounded by
 * `readCurrentPageSignals`; `encodeURIComponent` additionally guarantees
 * no value can break out of the query string or inject anything — this
 * can only ever ADD safe query parameters, never alter the href's origin
 * or path.
 */
export function appendAttributionParams(href: string, record: FirstTouchRecord): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }

  const fields: Record<string, string | undefined> = {
    utm_source: record.utmSource,
    utm_medium: record.utmMedium,
    utm_campaign: record.utmCampaign,
    utm_content: record.utmContent,
    utm_term: record.utmTerm,
    referrer_host: record.referrerHost,
    landing_path: record.landingPath,
    first_touch_at: record.firstTouchAt,
  };

  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(`${ATTRIBUTION_PARAM_PREFIX}${key}`, value);
  }

  return url.toString();
}

/**
 * Whether `href` points at the app (app.tallyvis.com) origin — the only
 * links worth rewriting. Expects an already-ABSOLUTE href (e.g. a DOM
 * anchor's resolved `.href` property, not its raw, possibly-relative
 * `getAttribute("href")`) — a bare relative path has no origin of its own
 * and correctly fails to parse here, returning `false`.
 */
export function isAppOriginLink(href: string): boolean {
  try {
    return new URL(href).origin === new URL(APP_URL).origin;
  } catch {
    return false;
  }
}
