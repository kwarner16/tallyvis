import { createHash } from "node:crypto";
import type { PropertyImage, PropertyMetadata } from "@tallyvis/types";
import { AiProviderError, analyzePropertyDetailed, type AnalyzePropertyResult } from "@tallyvis/ai";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { getBusinessById } from "../repositories/businesses";
import { getSubscriptionByBusinessId } from "./subscriptions";
import { buildEntitlementContext, enforceAiUsageAllowance, EntitlementError } from "./entitlements";

export type { AnalyzePropertyResult };
export { AiProviderError, type AiErrorCategory } from "@tallyvis/ai";

/**
 * Server-side AI analysis orchestration (Phase 11 — see
 * docs/decisions/0013-ai-analysis-foundation.md). This is the only place
 * `apps/app` can reach `@tallyvis/ai` from — never directly, and never
 * from client code, so the provider (and its API key) never leaves the
 * server. This file owns authorization and input bounds; `@tallyvis/ai`
 * owns everything provider- and schema-specific.
 */

export interface AnalyzePropertyInput {
  images: PropertyImage[];
  property: {
    stories?: number;
    address?: string;
  };
}

/**
 * Mirrors `apps/app/src/lib/estimator/industry-config.ts`'s `maxPhotos`
 * (6) — not imported from it, since `services/api` can never depend on an
 * app (see CLAUDE.md's module boundary rules). This is the authoritative
 * bound either way: a client-side limit is UX guidance only, never
 * trusted as the real enforcement.
 */
const MAX_IMAGES = 6;
/**
 * Every photo now reaches this function pre-compressed by the client (see
 * apps/app/src/lib/imageCompression.ts) — compression targets ~450KB raw
 * per photo, resized to Anthropic's own documented max useful resolution
 * (1568px long edge), specifically to fit within Vercel Functions' hard
 * 4.5MB total request body limit once base64-encoded (confirmed against
 * Vercel's current docs — see next.config.ts's own comment). This
 * authoritative re-check is deliberately more generous than that ~450KB
 * client target, not equal to it: its job is catching a client that skips
 * compression entirely or sends something anomalous, not second-guessing
 * normal compression variance across differently-detailed real photos.
 * 6 * 1.5MB raw would total ~12MB base64-encoded if every photo hit this
 * ceiling simultaneously — that scenario is caught first by Vercel's own
 * platform limit and next.config.ts's `bodySizeLimit`, both stricter than
 * this; this check's real job is bounding any ONE photo's size, not the
 * whole request (those two already do that).
 */
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

function approxDecodedBytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * The authoritative input check — a client's own limits (form validation,
 * `maxPhotos`) are UX only. Throws a categorized `AiProviderError` (Phase
 * 12) rather than a bare `Error` so the UI can give the business a message
 * specific to what actually went wrong, not just a generic failure.
 */
function validateAnalyzeInput(input: AnalyzePropertyInput): void {
  if (!Array.isArray(input.images) || input.images.length === 0) {
    throw new AiProviderError("At least one photo is required to analyze a property.", "invalid-image");
  }
  if (input.images.length > MAX_IMAGES) {
    throw new AiProviderError(`No more than ${MAX_IMAGES} photos can be analyzed at once.`, "too-many-images");
  }
  for (const image of input.images) {
    const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]+)$/.exec(image.url);
    if (!match || !match[1]) {
      throw new AiProviderError("Each photo must be a valid image.", "invalid-image");
    }
    if (approxDecodedBytes(match[1]) > MAX_IMAGE_BYTES) {
      throw new AiProviderError("Each photo must be smaller than 1.5 MB after processing.", "image-too-large");
    }
  }
}

/**
 * A short-lived, process-local memo of recent analyses, keyed by a hash of
 * everything that actually determines the result (which business, what
 * photos, what property details) — "avoid duplicate calls for identical
 * analysis inputs when practical" from the Phase 11 brief. This is a
 * best-effort, single-process cache, not a distributed rate limiter or a
 * usage-metering system — see the ADR for why that's the right scope for
 * this phase. Entries expire; a failed analysis is never cached, so a
 * transient provider error doesn't get "remembered" as the answer.
 */
const DEDUP_TTL_MS = 5 * 60 * 1000;
const dedupCache = new Map<string, { result: AnalyzePropertyResult; expiresAt: number }>();

/** The direct, un-embedded `/estimate` demo's dedup/usage key — see `runAnalysisFor`'s own comment on why it's exempt from entitlement/usage enforcement entirely. Not a real business id and must never resolve to one. */
const PUBLIC_DEMO_KEY = "public-demo";

function dedupKey(businessId: string, input: AnalyzePropertyInput): string {
  const hash = createHash("sha256");
  hash.update(businessId);
  hash.update(JSON.stringify(input.property));
  for (const image of input.images) hash.update(image.url);
  return hash.digest("hex");
}

function pruneExpired(now: number): void {
  for (const [key, entry] of dedupCache) {
    if (entry.expiresAt <= now) dedupCache.delete(key);
  }
}

/**
 * TallyVis V2 Phase 3 (2026-12) AI usage/cost enforcement. Reuses `key`
 * (the existing content-based dedup hash) as the BASE of the usage
 * ledger's idempotency key, bucketed to the same `DEDUP_TTL_MS` window
 * the in-process cache already uses above it — deliberately, not a new
 * mechanism:
 *   - An identical request within the window never even reaches this
 *     function (the cache return above short-circuits it) — zero
 *     provider cost, zero charge.
 *   - A RETRY of a request that failed earlier in the same window (the
 *     failed result was never cached, so it reaches here again) shares
 *     the same idempotency key as the first attempt — `recordAiUsageIfAllowed`
 *     reports it as a no-op "duplicate" rather than charging a second
 *     unit, but — unlike a limit-reached rejection — does NOT block the
 *     retry from proceeding.
 *   - An identical request in a LATER window (the cache entry expired) is
 *     a new idempotency key — a genuine new charge, because it is a real
 *     new call to the paid provider.
 * The unit is charged here, BEFORE the provider call — i.e. on every real
 * attempt, successful or not — because Anthropic bills for tokens sent/
 * received on an attempt regardless of whether `@tallyvis/ai`'s own
 * response validation later accepts the result; undercounting real spend
 * is the wrong failure mode for a cost-protection control. A charge is
 * never issued for a request that fails the input-bounds check above (the
 * provider is never called) or that's rejected by the entitlement check
 * below (ditto).
 *
 * `businessId` is `undefined` for exactly one caller: the direct,
 * un-embedded `/estimate` demo (docs/decisions/0027-direct-estimator-demo-mode.md),
 * which by design has no real business relationship at all — there is no
 * subscription row to meter this against, so it's deliberately exempt
 * from entitlement/usage enforcement here, not merely "found no business
 * and failed open." Its cost exposure is instead bounded by
 * `apps/app/src/lib/publicActions.ts`'s own per-IP throttle on this
 * exact action, since a per-tenant ledger has nothing to attach to for a
 * caller with no tenant.
 */
async function runAnalysisFor(db: Queryable, businessId: string | undefined, input: AnalyzePropertyInput): Promise<AnalyzePropertyResult> {
  validateAnalyzeInput(input);

  const now = Date.now();
  const key = dedupKey(businessId ?? PUBLIC_DEMO_KEY, input);
  const cached = dedupCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  if (businessId) {
    const business = await getBusinessById(db, businessId);
    if (!business) {
      throw new AiProviderError("This business could not be found.", "no-access");
    }
    const subscription = await getSubscriptionByBusinessId(db, businessId);
    const ctx = await buildEntitlementContext(db, business, subscription);
    const idempotencyKey = `${key}:${Math.floor(now / DEDUP_TTL_MS)}`;
    try {
      await enforceAiUsageAllowance(db, ctx, idempotencyKey, new Date(now));
    } catch (err) {
      if (err instanceof EntitlementError) {
        throw new AiProviderError(err.message, err.reason === "usage-limit" ? "usage-limit" : "no-access");
      }
      throw err;
    }
  }

  const metadata: PropertyMetadata = {
    vertical: "window-cleaning",
    address: input.property.address,
    customerDeclaredStories: input.property.stories,
  };

  // No automatic retries here (or in @tallyvis/ai) — a failed call fails
  // once, and it's the caller's UI job to offer a manual retry, exactly
  // the pattern the estimator's "analyzing" step already used pre-Phase-11.
  const result = await analyzePropertyDetailed(input.images, metadata);

  pruneExpired(now);
  dedupCache.set(key, { result, expiresAt: now + DEDUP_TTL_MS });
  return result;
}

/**
 * Authenticated business-side analysis — `session.businessId` is the only
 * source of "which business," derived from the validated session cookie
 * the same way every other function in this package is. There is no
 * businessId parameter here for a caller to substitute. `db` was
 * previously unused (Phase 11 analysis is not persisted; see the ADR) but
 * is now load-bearing — TallyVis V2 Phase 3's entitlement/usage
 * enforcement in `runAnalysisFor` reads the business's subscription and
 * writes to the `ai_usage_events` ledger through it.
 */
export async function analyzePropertyForBusiness(
  db: Queryable,
  session: AuthSession,
  input: AnalyzePropertyInput,
): Promise<AnalyzePropertyResult> {
  return runAnalysisFor(db, session.businessId, input);
}

/**
 * The public estimator's counterpart — `businessId` is resolved by the
 * caller (`apps/app/src/lib/publicActions.ts`) via `resolveEmbedBusiness`,
 * the exact same pattern `createQuotePublic` already uses, never from
 * anything the browser asserts about itself. `undefined` means the
 * direct, un-embedded `/estimate` demo (no real business at all — see
 * `runAnalysisFor`'s own comment). This is the only AI entry point
 * reachable without a session; the customer-facing `/quote/[token]`
 * share-link view has no path to this function at all.
 */
export async function analyzePropertyPublic(
  db: Queryable,
  businessId: string | undefined,
  input: AnalyzePropertyInput,
): Promise<AnalyzePropertyResult> {
  return runAnalysisFor(db, businessId, input);
}
