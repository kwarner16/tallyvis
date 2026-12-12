# 0050 — Self-service onboarding and AI cost-protection hardening (TallyVis V2 Phase 4)

**Status:** Accepted

## Context

Phase 4 had two goals that turned out to be entangled: build a complete self-service onboarding journey (a new customer should be able to register, configure, and publish a working estimator in about five minutes without Kyle's help), and close a set of real gaps the Phase 3 implementation report (`0049`) explicitly flagged as unresolved — grandfathered access, AI provider cost protection under concurrency, durable demo rate limiting, a residual trial-eligibility gap, and paid AI usage periods that didn't actually align with real billing cycles.

## Grandfathered access: heuristic backfill, not blanket backfill

Migration `0028`'s original backfill (never applied to production — confirmed in the Phase 3 report, so safe to revise in place rather than layer a corrective migration on top) granted `legacy_access_grandfathered = TRUE` to every pre-existing business unconditionally. That would have permanently granted free access to every historical test/abandoned/never-used account, not just real customers — exactly what this phase's brief said not to do.

The revised backfill only grandfathers a business with **no subscription row** that also shows a real activity signal: `activated_at IS NOT NULL` or at least one row in `quotes`. A business with neither signal is left `FALSE` and resolves to `no_record` (no access) once this ships. `services/api/src/db/reconcileLegacyAccess.ts` is a new, read-only report distinguishing "auto-grandfathered" from "needs review," so the owner can explicitly grant any ambiguous business via the existing `grant-legacy-access` CLI — this script writes nothing itself.

Separately, `resolveEntitlementState` (Phase 3) checked `legacyAccessGrandfathered` *before* even looking for a subscription row, which meant a grandfathered business with a real but canceled/past-due subscription would still resolve to the access-granting `grandfathered` state — silently overriding its own cancellation. Phase 4 moves the grandfather check to apply **only** as the no-subscription-row fallback, so a real subscription's status is always authoritative once one exists.

## AI cost protection: three independent gaps, three independent fixes

1. **Cross-process duplicate requests.** Phase 3's per-business usage ledger prevented double-*charging* a concurrent duplicate request, but not a double *provider call* — nothing stopped a second concurrent request from calling the real AI provider a second time for the same logical request. `ai_usage_events.completed_at` (migration 0029) closes this: the request that wins the idempotency-key insert is the "leader," and stamps `completed_at` once its real provider call settles. A concurrent "follower" (same idempotency key, `completed_at` still `NULL`) is told to retry shortly rather than calling the provider itself; a genuine *later* retry (the leader already finished) proceeds normally. `services/aiAnalysis.ts` additionally keeps an in-process `Map` of in-flight promises so a same-instance concurrent duplicate gets the real, shared result instead of an error — a UX optimization on top of the DB-level correctness guarantee, not a substitute for it.

2. **Durable demo protection.** The direct, un-embedded `/estimate` demo had only a single-process, per-IP in-memory throttle — blind to other serverless instances and to IP rotation. Rather than build more elaborate distributed rate-limiting around a real paid provider call, the demo path now **always** runs `@tallyvis/ai`'s deterministic mock analyzer (`runAnalysis(mockProvider, ...)`), regardless of what `AI_PROVIDER` is configured to for real businesses — eliminating most of the real cost exposure by construction. A new durable, hashed-IP-keyed ledger (`demo_ai_usage_events`) still bounds request *volume* (defense in depth against scraping/abuse), with both a per-client and a global daily ceiling, both configurable.

3. **Global spending ceilings.** `services/aiCostProtection.ts` adds a pool-wide daily ceiling (separate limits for the trial pool and the paid pool, both configurable via env vars) checked before every per-business charge, plus a single `AI_EMERGENCY_DISABLE` env var that instantly blocks every AI analysis path. These are request-count ceilings, not dollar budgets — real provider pricing was never verified against live credentials in this environment, so no dollar figure is asserted as fact.

## Trial abuse: one authoritative check, used everywhere

`isTrialEligible` previously only consulted the subscription row's own `trialUsedAt` — so a business whose `startTrialForNewBusiness` call found its email already in `trial_grants` (and therefore created no subscription row) would, on reaching Stripe Checkout, appear "eligible" again. `isTrialEligible` now also consults `trial_grants` directly, and `createCheckoutSessionForPlan` no longer grants a Stripe-level `trialDays` under any circumstance — the no-card trial at signup is the one trial mechanism now. Every pre-existing `createCheckoutSessionForPlan` test asserting a granted Stripe trial was updated or removed accordingly (one test — "30-day promotional trial length through Dec 31, 2026" — tested a calendar-based promo policy Phase 3 had already removed from `trial.ts`; it was deleted outright as doubly obsolete, not merely patched).

## Paid AI usage reset: aligned to the real billing cycle, not the UTC calendar

Phase 3 scoped a paid business's monthly AI allowance to the UTC calendar month (`"YYYY-MM"`). That's wrong twice over: a business billed on the 15th would get a fresh allowance on the 1st, unrelated to their real cycle, and — critically — an **annual** subscription's `current_period_start`/`_end` spans the whole year, so using it directly as the scope would have meant one allowance for all twelve months, the literal bug the brief flagged.

`resolveAiAllowance` now scopes to "how many whole ~30-day months have elapsed since `currentPeriodStart`" (`monthsElapsedSince`), using the real Stripe `current_period_start` `billingWebhooks.ts` already captures. For a monthly subscription this reduces to effectively the same granularity as before, just correctly offset to the business's real billing day. For an annual subscription it produces 12 distinct monthly scopes across the year. A plan upgrade/downgrade never resets the count, because changing `plan_id` never touches `current_period_start` — only the limit changes.

## Self-service onboarding: a new, separate wizard

`/dashboard/setup` (business info → industry → pricing → estimator → publish) is a new route, deliberately separate from `/dashboard/onboarding` (Phase 14/3's plan-selection page, unchanged). Progress is five nullable timestamps on `businesses` (migration 0029), stamped only on explicit owner confirmation — never inferred. Existing, working components are reused rather than rebuilt: the pricing step embeds `PricingPageClient` unchanged; the estimator step reuses the existing live-preview-iframe pattern `WebsiteInstallClient.tsx` already established.

A new, non-persisting "test estimate" path (`services/testEstimate.ts`) runs a genuinely real AI analysis and pricing calculation against the business's own configuration without ever creating a `customers`/`quotes` row — deliberately distinct from the pre-existing `/dashboard/website` "Test it" flow, which creates a real (if synthetic) quote and remains unchanged for that page's own purpose.

Installation verification gained one new signal, `embed_first_external_load_at`, stamped only when `/embed/[embedId]` detects it's genuinely running inside an iframe with no `?preview=1` marker — the marker is what lets `WebsiteInstallClient.tsx`'s own preview iframe (which loads the exact same URL) avoid falsely satisfying "genuinely loaded on an external site."

## What this phase deliberately did not build

Assisted website-information extraction (section 6 of the brief) was deferred outright, per the brief's own explicit permission ("if safe extraction cannot be implemented efficiently, defer it rather than delaying the core onboarding journey") — a correct SSRF defense (DNS-rebinding-proof IP pinning, redirect handling, response bounding) is real security-sensitive engineering that would have traded against the core wizard. The "website" field is still collected, as plain text, with no extraction.
