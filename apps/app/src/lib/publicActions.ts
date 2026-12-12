"use server";

import { createHash } from "node:crypto";
import { after } from "next/server";
import { headers } from "next/headers";
import { demoPricingConfiguration } from "@tallyvis/config";
import type { Business, PricingConfiguration, Quote } from "@tallyvis/types";
import {
  acceptQuoteByToken,
  AiProviderError,
  analyzePropertyPublic,
  createQuotePublic,
  updateQuotePublic,
  declineQuoteByToken,
  describeEvidenceGaps,
  getActiveConfigurationForBusiness,
  getDb,
  getQuoteByShareToken,
  requestQuoteChangesByToken,
  resolveEmbedBusiness,
  resolvePublicBusinessSummary,
  recordEmbedFirstExternalLoad,
  type AnalyzePropertyInput,
  type AnalyzePropertyResult,
  type CreateQuoteInput,
  type PublicBusinessSummary,
  type PublicQuoteView,
} from "@tallyvis/api";
import { describeAiErrorCategory } from "./aiErrorMessages";
import { sanitizeForPublicDisplay } from "./errorSanitization";
import { ESTIMATOR_NOT_CONFIGURED_MESSAGE, DEMO_ESTIMATE_NOT_SAVED_MESSAGE } from "./publicBusinessErrors";
import { buildQuoteDashboardUrl } from "./urls";
import type { ActionResult } from "./actionResult";

/**
 * Unauthenticated actions for the public `/estimate/*` customer wizard and
 * the `/quote/[token]` customer-facing quote view.
 *
 * Every exported function here returns an `ActionResult<T>` — never
 * throws to the client — because Next.js strips a thrown error's real
 * message in a production build (see `actionResult.ts`'s own
 * comment for how this was confirmed, not assumed). Anything unexpected
 * (a genuine bug, a transient database error) is caught here and logged
 * server-side via `console.error` — safe fields only, matching
 * `@tallyvis/ai`'s own logging convention — then converted to one of the
 * same safe, categorized messages a deliberately-thrown error would have
 * used, never the raw error itself.
 *
 * "Which business" is resolved exactly ONE way now (2026-09 incident —
 * see docs/decisions/0027-direct-estimator-demo-mode.md): an `embedId`
 * (Phase 14 — see docs/decisions/0016-onboarding-billing-embed.md), the
 * PUBLIC, opaque identifier a website embed asserts, resolved
 * server-side via `resolveEmbedBusiness` — never trusted as an internal
 * businessId, never used for anything beyond this public lookup. There is
 * NO fallback business for a missing `embedId` — the direct, un-embedded
 * `/estimate` wizard (the marketing site's own "Try the Estimator" button
 * — see `apps/web`'s `FinalCta.tsx`/`Nav.tsx`) has no real business
 * relationship with its visitor at all (ADR 0011 said so explicitly: "it
 * creates a quote before any business relationship exists from the
 * visitor's side"), so every action below that touches a REAL business or
 * persists REAL data now requires `embedId` outright; anything that can
 * run without one uses `@tallyvis/config`'s standalone
 * `demoPricingConfiguration`/a clearly-labeled demo summary instead of
 * ever resolving an arbitrary real business.
 */

const GENERIC_FAILURE_MESSAGE = describeAiErrorCategory("unknown");

/** Clearly labeled per CLAUDE.md's mock/demo-labeling convention — this is never a real business, and must never be mistaken for one downstream. */
const DEMO_BUSINESS_SUMMARY: PublicBusinessSummary = { name: "Tallyvis (Demo)", phone: "" };

function logUnexpected(action: string, err: unknown): void {
  // Never the raw error object (could carry request/connection internals) —
  // only its own message, and only server-side.
  console.error(`[publicActions] ${action} failed unexpectedly:`, err instanceof Error ? err.message : "non-Error thrown");
}

/**
 * TallyVis V2 Phase 3 (2026-12) cost protection for `analyzePublicPropertyAction`
 * — the one unauthenticated path that triggers a real AI analysis.
 * This in-process, single-instance throttle (resets on cold start, blind
 * to other instances — same documented limitation as every other
 * best-effort per-IP throttle in this codebase, e.g.
 * `creatorApplicationPublicActions.ts`) is now a FIRST, cheap layer only;
 * the real durable, cross-process protection is
 * `services/api`'s `checkAndRecordDemoAiUsage` (TallyVis V2 Phase 4),
 * which this action also calls below via `demoClientKey`. Kept rather
 * than removed because it's a free, zero-DB-round-trip first filter for
 * the common case (one visitor clicking rapidly).
 */
const ANALYZE_WINDOW_MS = 60 * 1000;
const ANALYZE_MAX_PER_WINDOW = 6;
const analyzeAttempts = new Map<string, number[]>();

async function clientKey(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/**
 * TallyVis V2 Phase 4 — a one-way hash of the raw IP `clientKey()` above
 * returns, for the one case that durable key actually gets PERSISTED
 * (`demo_ai_usage_events`, via `checkAndRecordDemoAiUsage`). The raw
 * `clientKey()` value is fine to hold only in an in-process `Map` (never
 * written anywhere) but must never be written to a database as plain
 * text — see migration 0029's own comment on why that table stores only
 * a hash.
 */
async function hashedDemoClientKey(): Promise<string> {
  return createHash("sha256").update(await clientKey()).digest("hex");
}

function isAnalyzeThrottled(key: string): boolean {
  const now = Date.now();
  const attempts = (analyzeAttempts.get(key) ?? []).filter((at) => now - at < ANALYZE_WINDOW_MS);
  const throttled = attempts.length >= ANALYZE_MAX_PER_WINDOW;
  if (!throttled) attempts.push(now);
  analyzeAttempts.set(key, attempts);
  return throttled;
}

async function requirePublicBusiness(embedId: string): Promise<Business> {
  const business = await resolveEmbedBusiness(getDb(), embedId);
  if (!business) throw new Error(ESTIMATOR_NOT_CONFIGURED_MESSAGE);
  return business;
}

async function requirePublicBusinessId(embedId: string): Promise<string> {
  return (await requirePublicBusiness(embedId)).id;
}

/**
 * Only what the estimator result page actually renders (business name and
 * branding) — deliberately NOT the full `Business` record `requirePublicBusiness`
 * resolves internally. See `resolvePublicBusinessSummary`'s own comment
 * for the over-exposure bug class this closes (found during the Stripe V1
 * hardening audit, not a reported incident) — the full record includes
 * the owner's login email and internal database id, and because this
 * crosses a client/server boundary (a Server Action called from a client
 * component), those fields were genuinely transmitted to the browser on
 * every page load, not merely present in a server-side object.
 */
export async function getPublicBusinessAction(embedId?: string): Promise<ActionResult<PublicBusinessSummary>> {
  if (!embedId) return { ok: true, data: DEMO_BUSINESS_SUMMARY };
  try {
    const summary = await resolvePublicBusinessSummary(getDb(), embedId);
    if (!summary) return { ok: false, message: ESTIMATOR_NOT_CONFIGURED_MESSAGE };
    return { ok: true, data: summary };
  } catch (err) {
    logUnexpected("getPublicBusinessAction", err);
    return { ok: false, message: GENERIC_FAILURE_MESSAGE };
  }
}

export async function getPublicActiveConfigurationAction(embedId?: string): Promise<ActionResult<PricingConfiguration>> {
  if (!embedId) return { ok: true, data: demoPricingConfiguration };
  try {
    const businessId = await requirePublicBusinessId(embedId);
    const configuration = await getActiveConfigurationForBusiness(getDb(), businessId);
    return { ok: true, data: configuration };
  } catch (err) {
    if (err instanceof Error && err.message === ESTIMATOR_NOT_CONFIGURED_MESSAGE) {
      return { ok: false, message: err.message };
    }
    logUnexpected("getPublicActiveConfigurationAction", err);
    return { ok: false, message: GENERIC_FAILURE_MESSAGE };
  }
}

/**
 * Used by `/embed/[embedId]`'s landing page (verify BEFORE redirecting into
 * the wizard) and by `EstimatorContext`'s own re-verification of a cached
 * id on later mounts. Three-way result, not a plain boolean (2026-09
 * "lost tenant identity" incident — see docs/decisions/0026): `true` — the
 * id resolves to a real business; `false` — CONFIRMED invalid (the lookup
 * itself completed and found nothing, e.g. a typo'd/deleted embed);
 * `null` — genuinely UNKNOWN, because something unexpected (a transient
 * DB error, a cold-start hiccup) prevented the lookup from completing at
 * all. Collapsing `null` into `false` (the previous behavior) meant a
 * transient failure looked EXACTLY like "this embed id doesn't exist,"
 * and every caller's "not valid → give up on this embed" handling then
 * silently discarded a perfectly real embed id — see `EstimatorContext`'s
 * own comment on why that must never resolve to the bare-estimator
 * fallback for a session that already established a real tenant.
 */
export async function verifyEmbedIdAction(embedId: string): Promise<boolean | null> {
  try {
    return Boolean(await resolveEmbedBusiness(getDb(), embedId));
  } catch (err) {
    logUnexpected("verifyEmbedIdAction", err);
    return null;
  }
}

/**
 * TallyVis V2 Phase 4 — called by `/embed/[embedId]/page.tsx` ONLY when
 * it detects it's genuinely running inside an iframe with no `?preview=1`
 * marker (see `recordEmbedFirstExternalLoad`'s own comment for exactly
 * what this does and doesn't prove). Deliberately swallows every error
 * rather than surfacing one — this is a best-effort dashboard-checklist
 * signal, never something a real install should ever be blocked on.
 */
export async function recordEmbedFirstExternalLoadAction(embedId: string): Promise<void> {
  try {
    await recordEmbedFirstExternalLoad(getDb(), embedId);
  } catch (err) {
    logUnexpected("recordEmbedFirstExternalLoadAction", err);
  }
}

/**
 * Phase 11 — the customer estimator's AI analysis step, moved server-side
 * (see docs/decisions/0013-ai-analysis-foundation.md). Previously
 * `/estimate/analyzing` imported `@tallyvis/ai` and called it directly
 * from the browser; that only worked because the Phase 4 mock needs no
 * secret. This is the one and only reachable path from an unauthenticated
 * caller to AI analysis — `/quote/[token]`'s public actions have no
 * equivalent, by design.
 *
 * Returns the full `AnalyzePropertyResult` (reconciled `analysis` *and*
 * the raw per-field `observation`) as of Phase 13 — the public wizard
 * still has no review UI that displays the observation (unchanged from
 * Phase 12's reasoning), but it's now preserved in `EstimatorContext` and
 * saved alongside the resulting quote if the customer completes the
 * request, so it can later be compared against whatever ends up confirmed.
 * See docs/decisions/0015-job-outcome-tracking.md.
 */
/**
 * Vision V1.1 (docs/decisions/0023-guided-capture-evidence-confidence.md)
 * — `evidenceMessages` (already-rendered, safe, fixed copy — see
 * `describeEvidenceGaps`) rather than the raw `evidence` object, computed
 * HERE rather than client-side: `/estimate/result` is a `"use client"`
 * component, and importing a real function (not just a type) from
 * `@tallyvis/api` there would pull the whole package — including its
 * Postgres driver — into the browser bundle (confirmed by a real build
 * failure, not a guess). `analysis`/`observation` already cross this exact
 * server/client boundary as plain data; this keeps the one function call
 * that touches them server-side too.
 */
export type AnalyzePublicPropertyResult = AnalyzePropertyResult & { evidenceMessages: string[] };

export async function analyzePublicPropertyAction(
  input: AnalyzePropertyInput,
  embedId?: string,
): Promise<ActionResult<AnalyzePublicPropertyResult>> {
  const key = await clientKey();
  if (isAnalyzeThrottled(key)) {
    return { ok: false, message: "You're analyzing photos a bit fast — please wait a moment and try again." };
  }

  // Safe, non-secret stage trace for exactly this kind of failure — never
  // the embed id itself, a photo, or any customer data, only presence/
  // counts/categories. Existing @tallyvis/ai logging already covers the AI
  // call itself (provider, model, latency, success); this covers the stage
  // before it, which previously had no visibility at all — the customer-
  // facing "isn't set up correctly" message could mean either "no embed id
  // was ever present" or "one was present but stale," and only this log
  // line can tell the two apart after the fact.
  const approxEncodedBytes = input.images.reduce((sum, image) => sum + image.url.length, 0);
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      event: "public-analyze-stage",
      stage: "requested",
      embedIdPresent: Boolean(embedId),
      imageCount: input.images.length,
      approxEncodedBytes,
    }),
  );

  // No `embedId` (the direct, un-embedded `/estimate` demo — see
  // docs/decisions/0027) never resolves a real business at all: TallyVis
  // V2 Phase 3's entitlement/usage enforcement in `runAnalysisFor`
  // treats `undefined` here as "no real tenant to meter" and skips it
  // entirely (see that function's own comment) — this demo path's only
  // cost protection is the per-IP throttle above, not a per-business
  // allowance, since there is no business to attach one to.
  let businessId: string | undefined;
  if (embedId) {
    try {
      businessId = await requirePublicBusinessId(embedId);
    } catch (err) {
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          event: "public-analyze-stage",
          stage: "business-resolution-failed",
          embedIdPresent: true,
        }),
      );
      if (err instanceof Error && err.message === ESTIMATOR_NOT_CONFIGURED_MESSAGE) {
        return { ok: false, message: err.message };
      }
      logUnexpected("analyzePublicPropertyAction (business resolution)", err);
      return { ok: false, message: ESTIMATOR_NOT_CONFIGURED_MESSAGE };
    }
  }

  try {
    const demoClientKey = businessId ? undefined : await hashedDemoClientKey();
    const result = await analyzePropertyPublic(getDb(), businessId, input, demoClientKey);
    console.log(
      JSON.stringify({ at: new Date().toISOString(), event: "public-analyze-stage", stage: "analysis-succeeded" }),
    );
    return { ok: true, data: { ...result, evidenceMessages: describeEvidenceGaps(result.observation) } };
  } catch (err) {
    const errorCategory = err instanceof AiProviderError ? err.category : "unknown";
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        event: "public-analyze-stage",
        stage: "analysis-failed",
        errorCategory,
      }),
    );
    if (err instanceof AiProviderError) return { ok: false, message: describeAiErrorCategory(err.category) };
    logUnexpected("analyzePublicPropertyAction", err);
    return { ok: false, message: GENERIC_FAILURE_MESSAGE };
  }
}

/**
 * Whether AI analysis is currently the Phase 4/11 heuristic mock (the
 * default — see `.env.example`) rather than a real computer-vision
 * provider. Not a secret — `AI_PROVIDER` only ever selects "mock" or
 * "anthropic", never the API key — but it must still be read server-side
 * and handed to the client explicitly rather than assumed, so the
 * "simulated" disclaimer CLAUDE.md requires for mocks stays accurate
 * if/when a business actually configures a real provider.
 */
export async function isUsingMockAiProviderAction(): Promise<boolean> {
  return (process.env.AI_PROVIDER?.trim() || "mock") !== "anthropic";
}

/**
 * Returns only the new quote's id, not the whole `Quote`. The estimator's
 * result page already has everything else it renders in memory, and this is
 * an unauthenticated endpoint anyone can call with any payload — handing
 * back the full persisted record (business id, the customer row, the
 * server-side estimate) would be more than the browser needs and more than
 * an anonymous caller should see.
 */
export async function createPublicQuoteAction(
  input: CreateQuoteInput,
  embedId?: string,
): Promise<ActionResult<{ id: string }>> {
  // The direct, un-embedded `/estimate` demo (no `embedId`) never
  // persists a real quote — see docs/decisions/0027-direct-estimator-demo-mode.md.
  // There is no real business relationship to attach it to, and the old
  // fallback (an arbitrary real business, "whichever signed up first")
  // was both a repeated tenant-isolation incident and dishonest: that
  // business never actually agreed to receive this request. This check
  // runs BEFORE any database access — the demo path never even connects.
  if (!embedId) return { ok: false, message: DEMO_ESTIMATE_NOT_SAVED_MESSAGE };
  try {
    const businessId = await requirePublicBusinessId(embedId);
    const quote = await createQuotePublic(getDb(), businessId, input, buildQuoteDashboardUrl, (finished) => {
      // Same reasoning as requestPasswordResetAction's identical `after`
      // registration: keeps this serverless function alive long enough for
      // the SMS send to actually complete without making the customer's
      // browser wait for it.
      after(() => finished);
    });
    return { ok: true, data: { id: quote.id } };
  } catch (err) {
    if (err instanceof Error && err.message === ESTIMATOR_NOT_CONFIGURED_MESSAGE) {
      return { ok: false, message: err.message };
    }
    // Anything else here is either a real validation error (e.g. the
    // required-service-address check in services/quotes.ts) — safe and
    // meant to be shown verbatim — or genuinely unexpected (a database/
    // infrastructure failure). `sanitizeForPublicDisplay` tells those apart
    // by shape (see errorSanitization.ts) rather than trusting every
    // `err.message` unconditionally.
    logUnexpected("createPublicQuoteAction", err);
    return { ok: false, message: sanitizeForPublicDisplay(err, "Could not save this request. Please try again.") };
  }
}

/**
 * The re-analysis counterpart to `createPublicQuoteAction` — called
 * instead of it once `/estimate/result` already created a quote earlier in
 * THIS SAME session (e.g. the customer went back to add another photo).
 * Without this, the improved analysis had nowhere to go and the business
 * was stuck seeing the original, worse-evidence submission forever
 * (2026-09 incident audit). See `updateQuotePublic`'s own comment for why
 * `quoteId` — a random id this same browser already received from its own
 * earlier `createPublicQuoteAction` call — is a safe basis for this,
 * scoped server-side to the SAME embed-resolved business either way.
 */
export async function updatePublicQuoteAction(
  quoteId: string,
  input: CreateQuoteInput,
  embedId?: string,
): Promise<ActionResult<{ id: string }>> {
  // Same demo-mode rule as `createPublicQuoteAction` above — there is
  // never a real quote to update without a real embedId either.
  if (!embedId) return { ok: false, message: DEMO_ESTIMATE_NOT_SAVED_MESSAGE };
  try {
    const businessId = await requirePublicBusinessId(embedId);
    const quote = await updateQuotePublic(getDb(), businessId, quoteId, input);
    return { ok: true, data: { id: quote.id } };
  } catch (err) {
    if (err instanceof Error && err.message === ESTIMATOR_NOT_CONFIGURED_MESSAGE) {
      return { ok: false, message: err.message };
    }
    logUnexpected("updatePublicQuoteAction", err);
    return { ok: false, message: sanitizeForPublicDisplay(err, "Could not save this request. Please try again.") };
  }
}

/**
 * For the customer-facing `/quote/[token]` view (Phase 10 — see
 * docs/decisions/0012-secure-quote-sharing.md). The raw share token IS the
 * authorization: `getQuoteByShareToken` resolves it server-side to exactly
 * one quote and its owning business, or nothing at all. There is no id
 * parameter here for a caller to substitute — only the token. Resolves to
 * `null` for an unknown/revoked/expired token AND for an unexpected
 * failure alike — the page already treats `null` as "we couldn't find
 * this estimate," which is also the safest thing to show for a failure a
 * customer has no way to act on anyway.
 */
export async function getPublicQuoteByTokenAction(token: string): Promise<PublicQuoteView | null> {
  try {
    const result = await getQuoteByShareToken(getDb(), token);
    return result ?? null;
  } catch (err) {
    logUnexpected("getPublicQuoteByTokenAction", err);
    return null;
  }
}

const QUOTE_ACTION_GENERIC_MESSAGES = {
  accept: "Could not accept this quote. Please try again.",
  decline: "Could not decline this quote. Please try again.",
  "request-changes": "Could not send your request. Please try again.",
} as const;

/** Customer action: accept. Operates only on whatever quote `token` resolves to — see `getQuoteByShareToken`'s comment. */
export async function acceptPublicQuoteAction(token: string): Promise<ActionResult<Quote>> {
  try {
    return { ok: true, data: await acceptQuoteByToken(getDb(), token) };
  } catch (err) {
    logUnexpected("acceptPublicQuoteAction", err);
    return { ok: false, message: sanitizeForPublicDisplay(err, QUOTE_ACTION_GENERIC_MESSAGES.accept) };
  }
}

/** Customer action: decline. Same token-only authorization as accept. */
export async function declinePublicQuoteAction(token: string): Promise<ActionResult<Quote>> {
  try {
    return { ok: true, data: await declineQuoteByToken(getDb(), token) };
  } catch (err) {
    logUnexpected("declinePublicQuoteAction", err);
    return { ok: false, message: sanitizeForPublicDisplay(err, QUOTE_ACTION_GENERIC_MESSAGES.decline) };
  }
}

/** Customer action: request changes / contact the business — persisted as a note, not a status change. */
export async function requestPublicQuoteChangesAction(token: string, note: string): Promise<ActionResult<Quote>> {
  try {
    return { ok: true, data: await requestQuoteChangesByToken(getDb(), token, note) };
  } catch (err) {
    logUnexpected("requestPublicQuoteChangesAction", err);
    return { ok: false, message: sanitizeForPublicDisplay(err, QUOTE_ACTION_GENERIC_MESSAGES["request-changes"]) };
  }
}
