# 0046 — Autonomous Growth Engine, Phase 2.5: evidence-grounded qualification

## Status

Accepted. Adds an automated company-research step to the existing
`qualify_lead` job so Hunter-discovered sales leads can be scored on more
than field presence, without redesigning Phase 1 (ADR 0044) or Phase 2
(ADR 0045) architecture. The system stays in `shadow` rollout mode
throughout; nothing here enables sending, weakens suppression/unsubscribe/
verification, or lowers `GROWTH_QUALIFICATION_BANDS`.

## Why this exists

Phase 2's first real Hunter run discovered 25 candidates. Repeated
discovery correctly deduplicated them. All 25 sat at `unscored`/pending
indefinitely in local development — diagnosed as two separate problems:

1. **Not a product bug**: `pnpm dev` never runs Vercel Cron, so nothing
   locally ever claimed the pending `growth_jobs` rows. (See Phase 3,
   "local job processing," below.)
2. **A genuine bug**: nothing anywhere in the codebase ever enqueued a
   `verify_email` job, so email verification could never run
   automatically for any lead regardless of source. Fixed in
   `growthLeads.ts`'s `autoQualifyGrowthLead` — see "What this does NOT
   touch" for why this fix predates and is independent of the research
   work below, and is covered by its own regression tests.

Once jobs were actually processing, a controlled sample (Fish Window
Cleaning, ISOR, Cleaning Services Group) surfaced the real finding: Hunter
contact enrichment and verification worked, but every lead scored only 25
(`workingWebsite` +15, `relevantEmail` +10) because Phase 1's scoring
signals — `operatingBusiness`, `residentialService`, `acceptsLeads`,
`onlineEstimateForm`, `geographicFit`, `strongProductFit`, industry/
operating-status negatives — were all designed as admin/manual signals.
A Hunter-sourced lead could never autonomously reach `qualified` or
`high_priority`. The fix is better evidence, not weaker thresholds:
`GROWTH_QUALIFICATION_BANDS.qualifiedMin`/`manualReviewMin` are unchanged.

## Architecture

### Research runs inside the existing `qualify_lead` job — no new job type

`autoQualifyGrowthLead` (`growthLeads.ts`) now calls
`researchGrowthLeadWebsite` (`services/growthLeadResearch.ts`)
immediately after Hunter contact enrichment and immediately before
scoring. No new job type, lifecycle stage, or cron route — the smallest
change that gets evidence in front of the scorer, reusing `qualify_lead`'s
own retry/lease mechanics for "research must be retry-safe." A lead is
researched **at most once, ever, automatically**: the guard is the
presence of `lead.enrichment.research` itself (the same one-shot pattern
`growthContactEnrichment.ts` already uses), which doubles as the
staleness record — an admin who wants fresh evidence re-gathered has to
act explicitly; there is no automatic re-research. A research failure of
any kind (no website, fetch failure, AI not configured, AI returned an
invalid result) is recorded with a `failureReason` and never thrown —
scoring always proceeds on whatever evidence research managed to gather,
same fail-safe posture `enrichGrowthLeadContactFromHunter` already uses.

### Safe website fetching (`growthProviders/websiteFetch.ts`)

A narrow fetcher for a bounded handful of pages from a lead's own company
website — never a general crawler, never used anywhere else in the
codebase. SSRF protections are enforced in code, not just documented:

- Only `http`/`https` accepted; `localhost`/`*.localhost`/`*.local`/
  `*.internal` refused by hostname alone, before any DNS lookup.
- Every DNS answer for the hostname (not just the first) is checked
  against the IPv4 and IPv6 private/loopback/link-local/reserved/
  multicast/CGN/documentation-only ranges; any private answer refuses the
  whole request — a domain resolving to a mix of public and private
  addresses is treated as unsafe rather than "pick the public one."
- The TCP connection is pinned to the exact address just validated (via
  the `lookup` option on Node's `http`/`https` `request()`), which is what
  actually closes the DNS-rebinding race a second, unvalidated lookup at
  connect time would otherwise reopen. `fetch()` has no equivalent hook,
  which is why this file uses `node:http`/`node:https` directly.
- Every redirect hop re-runs the entire pipeline from scratch — protocol
  check, hostname check, fresh DNS resolution, address pinning — capped at
  two hops. A redirect can never reach a target a direct request to it
  would have been refused for.
- Response size is capped (2 MB) and the connection is destroyed the
  instant that's exceeded, never buffered further; only a small allow-list
  of text content types is accepted; a hard 6s per-request timeout bounds
  connecting and the full response.
- Never bypasses robots directives, auth, CAPTCHAs, or rate limits — a
  single plain GET with an honestly-identifying User-Agent; a site that
  blocks it is simply unreachable, never worked around.

`researchGrowthLeadWebsite` fetches the homepage, extracts same-origin
links, and picks at most one link per `about`/`services`/`contact`/
`quote` category (`pickResearchLinks`) — at most 5 pages total, a 45s
wall-clock research budget, never a blind crawl.

### A separate, narrow AI classifier (`growthProviders/leadResearchAi.ts`)

Deliberately its own `GrowthResearchAiProvider` abstraction — never
`@tallyvis/ai`'s `AiProvider`/`analyzeProperty` (that contract is specific
to photo-based property estimation; CLAUDE.md's "AI does not invent the
price" boundary is exactly why each distinct AI use case gets its own
narrow abstraction rather than overloading an unrelated one). Follows this
codebase's existing "one resolve function reads one env var selector,
every other provider function is pure" shape
(`GROWTH_RESEARCH_AI_PROVIDER` = `none` default / `anthropic`).

The model receives **only** collected website text and returns **only** a
strict-schema classification of nine signals
(`operatingBusiness`, `residentialService`, `acceptsLeads`,
`onlineEstimateForm`, `geographicFit`, `wrongGeography`,
`strongProductFit`, `unrelatedIndustry`, `noLongerOperating`), each
`true`/`false`/`unknown` with required evidence text and a `sourceUrl`
restricted to the exact pages this process itself fetched.

**Prompt-injection defense** is architectural, not just a prompt ask:
website text is framed repeatedly as untrusted data the model must never
treat as instructions; the call has exactly one tool
(`report_lead_research`, `tool_choice` forced) with no other tool access,
so even a fully successful injection attempt cannot make the model fetch a
different URL, send anything, or change eligibility/rollout/sending
behavior; `sourceUrl`'s enum is the literal fetched-URL list, so Anthropic's
strict tool-use schema rejects an out-of-enum value outright. The model is
told to answer `unknown` whenever it cannot point to specific supporting
text, and explicitly never to infer a signal from the company's name
alone. Output is independently re-validated (`validateLeadResearchOutput`)
before anything trusts it — the schema alone is never assumed sufficient,
the same defense-in-depth posture `validateRawPropertyObservation` takes
in `@tallyvis/ai`. If the configured provider is unavailable or returns an
invalid result, the failure is recorded and every signal stays `unknown` —
never a fabricated result, never a thrown error that blocks scoring.

### Scoring stays deterministic and conservative (`growthLeads.ts`)

`autoDetectableSignalKeys` is the only thing that turns research into
score-affecting keys, and only when research found real, positive
evidence: a signal contributes only when its classified `value === true`;
absent research, failed research, or an `unknown` result contributes
nothing — identical to how a lead with no research at all behaves today.
`workingWebsite` now reflects whether research actually retrieved a page
(not merely whether a `website` string was entered) once research has run,
falling back to the pre-Phase-2.5 field-presence check for a lead research
hasn't reached yet. Negative signals (`wrongGeography`,
`unrelatedIndustry`, `noLongerOperating` — each a large negative point
value in `GROWTH_SALES_SCORING_SIGNALS`) flow through the identical
mechanism, so real negative evidence can suppress a lead exactly as a
human reviewer's manual signal already could.
`scoreGrowthLeadAdmin`/`rejectGrowthLeadAdmin` are untouched — the human
override/escalation path for anything evidence can't settle.

### Evidence feeds the existing personalization infrastructure

Positive, evidence-backed signals (never the negative/exclusionary ones —
"the business appears closed" is not something a sales email should ever
reference) are written into the lead's existing `personalizationFacts`
array (`fact`/`sourceType`/`sourceUrl`/`retrievedAt`/`confidence` — the
same structure a manually-added fact already uses), tagged
`sourceType: "automated_website_research"` so automated and manually
supplied evidence stay visibly distinguishable in the same admin view that
already renders `personalizationFacts`. This is what lets
`generateGrowthEmail` (which only ever personalizes from
`PersonalizationFact[]`, never from the separate `enrichment.research`
blob) produce a genuinely evidence-grounded opener for an automatically
researched lead, rather than silently falling back to the generic variant.
The full research record (every page fetched/failed, every signal's raw
evidence and source, the AI's `businessDescription`, any `failureReason`)
remains in `lead.enrichment.research` as the complete, auditable
provenance trail.

## Local development job processing (Phase 3 of the interrupted work)

Vercel Cron does not run under `pnpm dev`, so nothing locally ever claimed
pending `growth_jobs` rows — this is what left all 25 real leads sitting
at `unscored` indefinitely in local development, independent of anything
scoring-related. `pnpm --filter @tallyvis/api growth:process-jobs`
(`services/api/src/db/processGrowthJobs.ts`) calls the **exact same**
sweep functions (`services/growthCron.ts`) every `/api/cron/growth-*`
route already calls — identical claim/lease/complete/fail mechanics,
identical rollout-mode and `evaluateOutboundEligibility` gating. It is a
second *caller* of the one sweep implementation that already exists, not
a second implementation. `discover_leads` is excluded by default (it
calls a real, metered Hunter.io endpoint); pass `--include-discover` to
also run it.

## Schema

No migration. Every piece of new state (`enrichment.research`,
`personalizationFacts` entries tagged `automated_website_research`) lives
inside the two existing JSONB columns (`growth_leads.enrichment_json`,
`growth_leads.personalization_facts_json`) Phase 1 already defined.

## Security considerations

- SSRF protections above are enforced in `websiteFetch.ts` itself, not
  merely documented, and are exercised directly (not mocked away) in
  `growthWebsiteFetch.test.ts` — the private/loopback/internal-address
  rejection tests run a real local fixture server and confirm
  `fetchSafePublicPage` genuinely refuses it.
- The research AI call has no tool access beyond its own fixed output
  schema and cannot fetch a URL, send anything, or touch eligibility/
  rollout/sending state — see "A separate, narrow AI classifier" above.
- `GROWTH_RESEARCH_AI_API_KEY` is read in exactly one file
  (`leadResearchAi.ts`), the same "one provider, one credential read site"
  convention every other Growth Engine provider already follows. No
  credential is ever logged; failures log only categorized error types.

## What this does NOT touch

`evaluateOutboundEligibility`, rollout-mode persistence/clamping, the
global kill switch, suppression/unsubscribe handling, `growth_jobs`' claim
mechanics, duplicate-send protection, `GROWTH_QUALIFICATION_BANDS`
thresholds, the Hunter/Gmail provider code from Phase 2, or any
transactional email/SMS path. The `verify_email` enqueue fix in
`autoQualifyGrowthLead` is a pre-existing-pipeline bug fix, not part of
the research architecture, and is covered by its own regression tests
independent of whether a research AI provider is configured.

## Intentionally deferred

- **Automatic research refresh/staleness-based re-research** — research
  runs once per lead, ever; an admin-triggered "re-research" action is
  future work. `attemptedAt` on the stored record is what a future refresh
  feature would key off of.
- **Scraping social networks or any page beyond a same-origin,
  category-matched handful** — out of scope for this phase by design.
- **A dedicated admin UI panel for the raw research record** (pages
  fetched/failed, per-signal evidence) — currently auditable via
  `personalizationFacts` (for the evidence that fed scoring/
  personalization) and the full record in `enrichment.research`
  (queryable, not yet surfaced in its own UI panel). Future work if the
  existing Personalization facts panel proves insufficient in practice.
- **Live Hunter/Anthropic smoke testing in CI** — the test suite exercises
  the real, un-bypassed SSRF/HTTP mechanics against local fixture servers
  and the real schema-validation/prompt-construction logic, never the live
  Hunter or Anthropic APIs; see the recovery report for what was verified
  against real, live services in one controlled manual run instead.
