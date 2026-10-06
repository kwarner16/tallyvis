import type { Queryable } from "../db/pg/client";
import * as acquisitionRepo from "../repositories/businessAcquisition";
import type { BusinessAcquisition } from "../repositories/businessAcquisition";

/**
 * Marketing acquisition attribution (SEO Growth Engine phase 2 — see
 * docs/decisions/0044-acquisition-attribution.md). Answers "which
 * marketing channel brought this business" — organic search, direct, a
 * UTM-tagged campaign, or a generic referral. This is INTENTIONALLY
 * separate from `services/creatorReferrals.ts`'s "which creator should be
 * paid a commission": the same signup can legitimately be "organic search,
 * first-touch" in this table AND "referred by creator Ben" in
 * creator_referrals — they answer different questions, are written by
 * different code paths, and neither ever reads or overwrites the other.
 */

const MAX_FIELD_LENGTH = 120;

/**
 * Raw signals the caller (apps/app) hands in, already decoded from
 * whatever transport carried them (signup form hidden fields, in
 * practice) — this module treats every field as fully untrusted input,
 * the same posture `PendingReferralAttribution` already documents for its
 * own cookie-decoded value. Nothing here is ever trusted for
 * authorization or billing.
 */
export interface PendingAcquisitionAttribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referrerHost?: string;
  landingPath?: string;
  firstTouchAt?: string;
}

/** Trims, bounds length, and turns an empty/whitespace-only value into `undefined` so downstream code never has to special-case `""`. */
export function sanitizeField(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, MAX_FIELD_LENGTH);
}

/**
 * A small, intentionally non-exhaustive allowlist of search-engine
 * hostnames — good enough to distinguish "this is probably organic
 * search" from "this is some other referring site" without pretending to
 * be a complete or authoritative list. See the ADR's "Organic search
 * detection" section for exactly what this can and can't tell us: a
 * matching hostname is a reasonable signal, not proof, and a visitor whose
 * browser/privacy settings strip the referrer entirely will never reach
 * this check at all (falls through to "direct").
 */
const SEARCH_ENGINE_HOSTS = [
  "google.",
  "bing.",
  "duckduckgo.",
  "yahoo.",
  "baidu.",
  "yandex.",
  "ecosia.",
  "startpage.",
];

function isSearchEngineHost(host: string): boolean {
  const lower = host.toLowerCase();
  return SEARCH_ENGINE_HOSTS.some((prefix) => lower.includes(prefix));
}

/**
 * Pure classification, given already-sanitized signals. Precedence,
 * highest first:
 *
 *   1. An explicit `utm_source` always wins — this is a deliberately
 *      tagged link (a creator outreach message, a cold-outbound email, a
 *      LinkedIn post, a future paid campaign), and whoever tagged it knows
 *      better than any inference this function could make. The raw value
 *      becomes the source label verbatim (lowercased), so new channels
 *      ("sales-partner", "paid-search", "newsletter", ...) never require a
 *      code change here — just a new UTM value on the link.
 *   2. A referring hostname matching a known search engine →
 *      "organic_search".
 *   3. Any other referring hostname → "referral" (the hostname itself is
 *      kept in a separate column for the admin view, never collapsed away).
 *   4. No signal at all → "direct". This is itself a meaningful, honest
 *      classification — not a failure to classify — see the ADR.
 */
export function classifySource(input: { utmSource?: string; referrerHost?: string }): string {
  if (input.utmSource) return input.utmSource.toLowerCase();
  if (input.referrerHost) {
    return isSearchEngineHost(input.referrerHost) ? "organic_search" : "referral";
  }
  return "direct";
}

/**
 * An implausible `firstTouchAt` (future, or further back than this
 * repo's furthest-reaching attribution window would ever need) can only be
 * a corrupted or hand-crafted value, never a real capture — clamped to
 * "now" rather than trusted. Mirrors
 * `creatorReferrals.ts`'s `plausibleFirstObservedAt` exactly, including
 * the reasoning: this value only ever affects display, never anything
 * monetary.
 */
const MAX_FIRST_TOUCH_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 days — generous for a B2B SaaS consideration window, not a tuned/validated figure

function plausibleFirstTouchAt(value: string | undefined, now: string): string | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  const nowMs = Date.parse(now);
  if (Number.isNaN(parsed) || parsed > nowMs || parsed < nowMs - MAX_FIRST_TOUCH_AGE_MS) return undefined;
  return value;
}

/**
 * Called exactly once, AFTER a brand-new business's row has already
 * committed — same timing contract as `attributeReferral` (see its own
 * comment for why: a later step in the SAME transaction failing and
 * rolling back must never leave attribution for a business that doesn't
 * exist). Unlike `attributeReferral`, this ALWAYS writes a row — including
 * a bare "direct" row when `pending` is undefined or empty — so the admin
 * view's source breakdown reflects every attributed business, not only
 * the ones with a traceable signal. (A business that signed up before
 * this feature shipped simply has no row at all, which is different from,
 * and distinguishable from, a genuine "direct" signup recorded after this
 * shipped.)
 *
 * Never throws for any input shape — a malformed or entirely absent
 * `pending` degrades to a plain "direct" row, never an error. Every
 * caller (mirrors `attributeReferral`'s identical contract) additionally
 * wraps this in a try/catch, so an unexpected database error here can
 * never be mistaken for signup itself having failed.
 */
export async function attributeAcquisition(
  db: Queryable,
  businessId: string,
  pending: PendingAcquisitionAttribution | undefined,
): Promise<BusinessAcquisition> {
  const utmSource = sanitizeField(pending?.utmSource);
  const utmMedium = sanitizeField(pending?.utmMedium);
  const utmCampaign = sanitizeField(pending?.utmCampaign);
  const utmContent = sanitizeField(pending?.utmContent);
  const utmTerm = sanitizeField(pending?.utmTerm);
  const referrerHost = sanitizeField(pending?.referrerHost);
  const landingPath = sanitizeField(pending?.landingPath);

  const now = new Date().toISOString();
  const firstTouchAt = plausibleFirstTouchAt(pending?.firstTouchAt, now);

  return acquisitionRepo.createBusinessAcquisition(db, {
    businessId,
    source: classifySource({ utmSource, referrerHost }),
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    referrerHost,
    landingPath,
    firstTouchAt,
  });
}
