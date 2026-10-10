# 0047 — Self-Serve Activation: Audit, Activation Definition, and First Slice

## Status

Accepted. First slice of the TallyVis Autonomous Growth System's "Self-Serve
Activation" initiative — eliminating founder-assisted onboarding as a
bottleneck to acquiring, onboarding, and activating new businesses. This
ADR intentionally does NOT implement the full initiative; see "Intentionally
deferred" below and the initiative's own remaining-roadmap writeup (outside
this repo, in the initiative brief).

## Why this exists

The founder asked for an audit of the current signup → first-useful-estimate
path, a friction map, a target self-serve flow, a concrete "activated
business" definition, and the smallest coherent first implementation slice
that moves toward it — explicitly NOT a speculative onboarding-wizard
rewrite.

## Audit finding: the self-serve path is more complete than assumed

Before writing any code, the actual repository (not prior ADRs, several of
which had drifted) was traced end to end:

- **Signup → business created**: a single form (business name, email,
  password), created inline inside one transaction — `signUp`
  (`services/api/src/services/auth.ts`) creates the `Business`, an
  **auto-applied default `PricingConfiguration`** (`windowCleaningDefaultPricingRules`
  from `@tallyvis/config`), the `User`, and the session, and **auto-generates
  a `publicEmbedId`** (`repositories/businesses.ts`'s `generatePublicEmbedId`).
  A business is never left with empty pricing or no public estimator.
- **Product access**: `hasProductAccess` treats "no subscription row" as
  legacy/full access, not a lockout — a brand-new business has full
  dashboard access immediately, with no card and no plan chosen. ADR 0016's
  "7-day no-card trial" framing describing the moment of signup is stale;
  a real (card-required) trial only starts via `/dashboard/onboarding` →
  Stripe Checkout, which is a later, optional step, not a gate.
- **Pricing/estimator config, embed, install**: the dashboard already has a
  pricing form with a live preview, a branding settings page, an
  **auto-generated, already-safe public embed id** (ADR 0027 removed the
  old arbitrary-business-fallback that caused a real cross-tenant leak), a
  website-install page with a platform picker (WordPress/GoDaddy/Shopify/
  custom HTML/iframe), copy-to-clipboard snippets, a **live preview iframe
  of the business's own real estimator**, and a best-effort
  "is this actually installed" signal (`embedLastSeenAt`).
- **Onboarding UX**: a DB-backed, per-user guided tour (migration 0019,
  `services/dashboardTour.ts`) walks a new owner through every real
  dashboard page, and a server-computed **`OnboardingChecklist`**
  (`apps/app/src/app/dashboard/page.tsx`) already tracks five real
  signals — plan chosen, pricing edited past the default, branding set,
  embed seen, and a quote existing — recomputed on every dashboard visit,
  dismissible only for the browser session.
- **Gap found and confirmed by reading the code directly**: the
  checklist's "Run a test estimate" item pointed at `/estimate`, the
  direct, un-embedded demo route — which, since ADR 0027, **never writes a
  quote at all** (confirmed via `apps/app/src/app/estimate/result/page.tsx`'s
  own comment: "Never attempted at all without a real `embedId`"). The
  checklist's own prescribed way to complete its fifth item could never
  actually complete it. This is the one concrete bug this slice fixes.
- **No analytics/events table exists anywhere** — nothing to build a
  signups/completion-rate/time-to-activation funnel on yet. The checklist's
  five booleans were the closest thing to an "activation" concept in the
  codebase, but were ad hoc, inline, unexported, and never persisted — no
  record existed of *whether* or *when* a business ever became activated.

Full friction map (A/B/C/D/E classification per initiative step) and the
proposed target flow were delivered directly to the founder as a
conversational report; this ADR covers only the implemented slice.

## What this slice implements

The smallest change that turns the existing, scattered activation signal
into one reusable, testable, persisted concept, and fixes the one
confirmed dead end:

1. **`services/api/src/services/activation.ts`** — `getActivationStatus(db,
   session)`, the single shared definition of the same five criteria the
   checklist already computed (`planChosen`, `pricingConfigured`,
   `estimatorBranded`, `websiteInstalled`, `testEstimateRun`), plus
   `isActivated` and `activatedAt`. `recordActivationIfNewlyActivated(db,
   session)` is the idempotent, one-way setter: does nothing unless every
   criterion is true, and never moves `activatedAt` once set.
   **(Superseded by this same ADR's "Re-evaluating activation" section
   below, written before any production migration — `isActivated` no
   longer requires all five; see that section for the corrected
   definition. Left here as the as-implemented record of this first
   slice.)**
2. **Migration `0026_business_activation.sql`** — adds
   `businesses.activated_at` (nullable `TEXT`/ISO string, matching every
   other timestamp column in this schema). Purely additive.
   `repositories/businesses.ts` gains `markBusinessActivated` (a
   `COALESCE`-guarded, idempotent `UPDATE`); `Business.activatedAt` is the
   new optional field on the shared type.
3. **`apps/app/src/app/dashboard/page.tsx`** now calls
   `recordActivationIfNewlyActivated` and builds the checklist's `done`
   flags from its result instead of re-deriving them inline — one
   definition, not two copies that could drift. The "Run a test estimate"
   link now points at the business's own real public estimator
   (`/embed/${business.publicEmbedId}`, the same URL the website-install
   page's live preview already uses) instead of the no-write `/estimate`
   demo, so the item can actually be completed the way it says.

This directly serves the initiative's "Phase 4: define activation"
ask — the definition now exists as a real, reusable, unit-tested artifact
(`services/api/src/__tests__/activation.test.ts`), not just a paragraph in
a report — and lays the groundwork for a future CEO-dashboard metric
(`activated_at IS NOT NULL` for an activated count, `activated_at -
users.created_at` for time-to-activation) without building any analytics
UI now.

## Why check-on-read, not event-driven

`recordActivationIfNewlyActivated` is called from the dashboard home page
load (its only caller) rather than wired into every individual mutation
(pricing save, settings save, the embed-touch webhook, quote creation).
This is a deliberate first-slice simplification: it's one call site, zero
risk to the five existing write paths, and in practice an owner finishing
the last unmet criterion almost always returns to `/dashboard` shortly
after (the checklist lives there). The tradeoff is precision:
`activated_at` reflects "next dashboard visit after the last criterion was
met," not the exact moment it happened. Precise per-step event timestamps
(for true funnel/drop-off-step analysis) are explicitly deferred — see
below.

## Re-evaluating activation (founder follow-up, before any production migration)

**(Superseded again by "Causal activation (founder follow-up #2)" below —
the `websiteInstalled && testEstimateRun` two-signal bar this section
settled on was itself found too weak and replaced with a real causal
signal. Left here as the as-implemented record of that intermediate step.)**

Before migration 0026 ever reaches production, the founder asked for the
definition itself to be re-examined — `activated_at` is write-once, so this
had to happen before a single real row could depend on it. The original
five-criterion AND (plan chosen, pricing edited past the default, branding
set, embed seen, a quote existing) conflated three genuinely different
lifecycle concepts:

- **Account created** — a `Business`/`User` row exists. Instant, at signup.
- **Onboarding configured** — optional setup: a plan chosen, pricing
  customized past the auto-applied default, branding set. None of these
  change whether TallyVis has already produced a real result for this
  business.
- **Product activated** — TallyVis has demonstrably worked: the business's
  real public estimator has been loaded, and a real quote exists.
- **Monetized** — a paid/trialing subscription exists. A separate,
  deliberately decoupled lifecycle event (see "Product access" above:
  `hasProductAccess` already grants full use with no subscription row at
  all, so gating "activated" on a plan would make the definition stricter
  than the product's own actual access rules).
- **Retained** — ongoing usage over time. Not modeled by anything in this
  slice; a future phase's concern.

Specifically:

- **`planChosen` removed from the activation criteria.** A business can
  fully experience TallyVis's core value — AI analysis, real pricing, a
  real quote — before ever choosing a plan, because `hasProductAccess`
  already allows it. Treating "activated" as requiring a plan would make
  the metric describe monetization, not value delivery, and the dashboard's
  own trial banner already communicates the plan-selection step
  separately — duplicating it in the checklist implied a false gate.
- **`pricingConfigured`/`estimatorBranded` removed from the activation
  criteria** (kept, renamed to `pricingCustomized`, as `OnboardingProgress`
  signals only). Pricing is valid and usable from the moment of signup —
  `version > 1` only measures "was it edited," not "is it broken" or "is it
  worth using." A business that never touches the default pricing can
  still get a fully real, correctly-priced quote; requiring an edit before
  calling that "activated" would be measuring a cosmetic/tuning decision,
  not value realized. Branding is purely cosmetic for the same reason.
- **`isActivated` is now `websiteInstalled && testEstimateRun` only.**
  `testEstimateRun` alone (any `quotes.length > 0`) is ambiguous: a quote
  can also come from the dashboard's own manual "New quote" flow
  (`services/quotes.ts`'s `createQuote`, reused unchanged since ADR 0010),
  which exercises the pricing engine but never the business's actual
  customer-facing AI estimator — the real product. Requiring
  `websiteInstalled` (`embedLastSeenAt` set) alongside it anchors
  activation to the real public estimator having been loaded at least
  once. This isn't a guaranteed causal link (no schema records which embed
  load produced which quote, and adding one is explicitly out of scope for
  this phase — see "Intentionally deferred"), but it's a deliberately
  conservative two-signal bar computed entirely from data that already
  exists. Concretely, it also means the Phase 1 fix (the checklist's "Run a
  test estimate" link now pointing at the business's own `/embed/[id]`)
  satisfies BOTH criteria in a single action — loading that URL touches
  `embedLastSeenAt`, and completing the wizard creates the quote — which is
  exactly the "one action, not five separate decisions" shape Phase 2
  below optimizes for everywhere else.
- `services/api/src/services/activation.ts`, `packages/types`'
  `Business.activatedAt`, the migration's own comment, and
  `activation.test.ts` were all updated to match (new tests specifically
  assert `isActivated` is reachable with zero plan/pricing/branding
  progress, and NOT reachable from a quote with no embed load, or an embed
  load with no quote).

`OnboardingProgress` (the three non-activation signals) is still computed
and returned by `getActivationStatus` — the dashboard checklist still shows
them, just explicitly as optional, not gating anything (see Phase 2 below).

## Phase 2 — reducing onboarding friction

Separate follow-up request: with the activation definition corrected, make
the actual signup → first-real-estimate experience require fewer decisions
and less confusion, reusing existing UI rather than building a wizard.

- **`OnboardingChecklist.tsx`** now takes `requiredItems`/`optionalItems`
  instead of one flat list. Only the two real activation steps (install,
  test) count toward the "X of Y done" progress and the auto-hide-once-done
  behavior; "Review your pricing" and "Add your branding" render
  underneath as a small, unchecked, un-pressured "Optional — customize
  anytime" line. "Choose a plan" was removed from the checklist entirely —
  the dashboard's existing trial banner already covers it, so keeping it in
  both places implied a step that isn't actually required.
- **Dashboard trial banner copy fix**: previously read "Choose a plan to
  unlock the full Tallyvis dashboard" — false, per `hasProductAccess`
  above; nothing is locked. Replaced with an accurate "You have full access
  right now — no card needed" plus a lower-pressure "View plans" link
  (was "Choose a plan").
- **Pricing page** (`PricingPageClient.tsx`/`PricingRulesForm.tsx`): a new
  callout, shown only while `version === 1` (i.e. still the untouched
  default), stating the business is already using ready-to-use recommended
  pricing and can customize "now or anytime." Every price field gained a
  one-line hint of what it actually does (e.g. "Added once, only if the
  home has 2+ stories" for the second-story surcharge) and the difficulty
  multipliers gained a one-line explanation plus their own default values
  as a suggested starting point — all derived from reading
  `packages/pricing`'s actual calculation logic, not guessed.
- **Settings page**: an intro line clarifying name/email are already set
  from signup and everything else here is optional; "(recommended)" tags
  on phone/service area (shown to customers, not required) and explicit
  "(optional)" tags on the SMS and branding section headers, so the page's
  required/recommended/optional tiers are stated, not implied.
- **Website install page** (`WebsiteInstallClient.tsx`): added Wix,
  Squarespace, and Webflow as dedicated platform tabs — mirroring the
  exact steps/snippet choices already shipped (unseen by a business until
  now) on the public `/install` guide, and carrying the same
  "REQUIRES HUMAN PLATFORM TEST" labeling that page's own WordPress/GoDaddy
  sections already used for a claim not yet confirmed against a real
  account (see CLAUDE.md's mock/unverified-work labeling rule) — so the
  dashboard and the public guide never contradict each other. Added a
  one-line "not sure? choose Iframe" pointer above the platform picker.
  Added a user-triggered (not polling) "Check now" button backed by a new
  `checkWebsiteInstallStatusAction` server action, so "Installation status"
  can show **Checking… / Successfully detected / Not detected yet** instead
  of only updating on a full page reload — no new infrastructure, one
  on-demand re-fetch of the business's own `embedLastSeenAt`. Moved the
  "Kyle will personally help" line out of the hero paragraph (where it read
  as a pre-emptive warning) into the "Not detected yet" state specifically
  (where it's an actually-useful offer). Expanded "Test it" to say
  explicitly that submitting is safe (it's the real estimator, so it
  creates a real quote, exactly like a customer's would), where to find it
  afterward (`/dashboard/quotes`), and that marking it "Declined" (an
  existing status transition, not a new capability) clears it from the
  active list with no billing effect — closing the "what do I do
  afterward?" gap Phase 2 asked about. The public estimator wizard itself
  (`/estimate/*`, `/embed/[embedId]`) is completely unchanged — all of this
  context lives on the pages that link INTO it, never inside the shared
  customer-facing flow, so a real customer never sees different behavior
  than a business owner testing it.

## Causal activation (founder follow-up #2)

A second founder review asked for the activation signal to be made
trustworthy enough to eventually drive product decisions — specifically,
to verify the two-signal `websiteInstalled && testEstimateRun` bar against
the REAL code paths rather than reasoning about it abstractly, since
`activated_at` is write-once and must be right before any production
migration.

### A. What each signal actually proves (traced against real code, not assumed)

- **`createQuotePublic(db, businessId, input, ...)`**
  (`services/api/src/services/quotes.ts:239`) is the ONLY code path a real
  customer's (or a business's own test's) submission through
  `/embed/[embedId]` → `/estimate/*` ever reaches. `businessId` here is
  always already resolved server-side from a validated embed id before
  this function is ever called (see `resolveEmbedBusiness`) — never
  client-supplied. It shares `persistPricedQuote` with the dashboard's own
  flow but is otherwise completely distinct.
- **`createQuote(db, session, input)`** (same file, line 127) is the
  dashboard's authenticated "New quote" button (ADR 0010) — a business
  manually entering a quote for itself, with no AI estimator and no
  customer involved. It calls the exact same shared `persistPricedQuote`
  helper `createQuotePublic` does.
- **Confirmed: `persistPricedQuote` writes NO source/origin field.**
  `quotesRepo.createQuoteRecord`'s input has nothing distinguishing which
  of the two callers created a given row. Before this phase, there was
  genuinely no way to tell a dashboard-manual quote from a real
  public-estimator quote by querying `quotes` alone.
- **`Business.embedLastSeenAt`** is touched by `resolveEmbedBusiness`
  every time `/embed/[embedId]` resolves to a real business — confirmed by
  reading `apps/app/src/app/embed/[embedId]/page.tsx` →
  `verifyEmbedIdAction` → `resolveEmbedBusiness`. Critically, **this
  includes the dashboard's OWN live-preview iframe** on
  `/dashboard/website` (`WebsiteInstallClient.tsx`'s preview `<iframe>`
  points its `src` straight at `${appOrigin}/embed/${business.publicEmbedId}`
  — the exact same route). So simply opening the Website settings page —
  with no snippet pasted anywhere, no test submitted — sets
  `embedLastSeenAt`. It proves "the embed route resolved for a real,
  valid business," nothing more; it was never safe to call this
  `websiteInstalled`.

### B. False-positive analysis — the Phase 2 definition confirmed too weak

The scenario the founder asked to investigate is real and was reproduced
in a test (`activation.test.ts`'s "an unrelated embed load plus an
unrelated manual quote together still do NOT activate"): a business opens
its own Website settings page once (embed resolves → `embedLastSeenAt`
set, via the preview iframe alone, no action taken) and separately clicks
"New quote" in the dashboard to manually enter a job (any quote exists).
Under the Phase 2 definition this satisfied BOTH
`websiteInstalled && testEstimateRun` — a false activation with zero real
customer-facing estimator usage. The two facts were causally unrelated;
the definition only checked that both happened to be true, not that one
caused the other.

### C. Final activation definition

`isActivated = Business.activatedAt !== undefined`. `activated_at` is now
a direct, exactly-once stamp of a real causal event — a quote
successfully created through `createQuotePublic` — not a live
re-derivation of proxy signals. See "Exact-moment recording" below for
where it's written.

### D. Event / data model

No new migration. `businesses.activated_at` (migration 0026, already
added, not yet applied to production) is unchanged in shape — only its
write-time semantics tightened. Deliberately NOT added:

- A `quotes.source`/`origin` column. Tagging every quote's origin would
  have worked, but would need a backfill decision for every pre-existing
  production quote (none of which recorded a source) with no way to know
  the true historical answer — and it's unnecessary, since stamping
  `activated_at` directly at the one call site that proves origin
  (`createQuotePublic`) gives the same correctness with zero schema
  change and zero backfill ambiguity.
- Separate `firstPublicEstimatorSubmissionAt`/`websiteInstalledAt`
  columns. The lifecycle model (account created → onboarding configured →
  first public estimator viewed → first public estimator submission →
  activated → monetized → retained) is real, but "first public estimator
  submission" and "activated" are the SAME event by this phase's own
  definition — a second column would just duplicate `activated_at`.
  "First public estimator viewed" already has an (honestly-labeled, soft)
  proxy in `embedLastSeenAt` — not reliable enough to warrant its own
  "first seen" column when the existing "last seen" one already serves
  the checklist's purpose. "Onboarding configured" and "monetized" are
  fully derivable live from existing `pricing_configurations`/
  `businesses`/`subscriptions` state — `OnboardingProgress` in
  `activation.ts` does exactly that, no persistence needed. "Retained" is
  not modeled by anything in this repo yet — explicitly future work.

### E. Exact-moment recording

`services/api/src/services/activation.ts`'s
`recordActivationFromPublicEstimatorSubmission(db, businessId)` is the
ONLY writer of `activated_at`, called from `createQuotePublic`
immediately after `persistPricedQuote` succeeds — not from any dashboard
read. It:

- Takes a raw `businessId`, never an `AuthSession` — `createQuotePublic`
  is anonymous by design; this function is the explicit "internal
  boundary separate from authenticated dashboard reads" the founder asked
  for, documented as trusting its caller to pass only a server-resolved
  id (the same rule `createQuotePublic` itself already follows).
- Reuses `markBusinessActivated` (Phase 1), whose `UPDATE ... SET
  activated_at = COALESCE(activated_at, $1)` is a single atomic
  statement — idempotent and race-safe with no read-then-write, so two
  concurrent first-ever submissions can't double-write; at worst each
  computes its own timestamp and the later `UPDATE` to commit wins,  a
  few-millisecond discrepancy not worth row-level locking to prevent.
- Is wrapped in its own try/catch, logging and swallowing any failure —
  it is a side effect of an already-successful quote, never a
  precondition for one. A transient failure here can never make a real
  customer's submission appear to fail, and nothing about quote creation
  is transactional with it.
- The old dashboard-read-time stamper, `recordActivationIfNewlyActivated`,
  is deleted entirely (not just superseded) — `getActivationStatus` is
  now a pure read of `Business.activatedAt`, with no write path of its
  own, so there is exactly one place activation can ever be set.

### F. Security review

The public/private boundary is unchanged, not weakened: the new function
sits entirely inside `createQuotePublic`'s own existing trust boundary,
reusing the SAME already-validated `businessId` variable already in
scope — it never accepts a businessId from a new entry point, never
exposes a new public action, and is not exported from `services/api`'s
public `index.ts` surface (only `quotes.ts`, a sibling internal module,
imports it directly). The dedicated cross-tenant test
("a public submission for business A can never be attributed to business
B even by businessId collision attempts") confirms the write itself is
correctly scoped by whatever id it's given, independent of upstream
resolution. No change to session handling, tenant isolation, or
`hasProductAccess`/billing enforcement.

### G. `embedLastSeenAt`/`websiteInstalled` renamed, not fixed

Given the preview-iframe finding in (A), `embedLastSeenAt` cannot
distinguish a real external installation from the business's own dashboard
page rendering its own preview, or from a one-off test click. Rather than
engineering a preview-vs-real distinction (a deeper, riskier change to
already-shipped Phase 2 behavior, and explicitly not requested), this is
documented honestly instead: the derived field is renamed
`embedEverLoaded` in `OnboardingProgress`, removed from `isActivated`
entirely, and the Website install page's copy was corrected (see "UX
copy corrections" below) to stop claiming "Successfully detected" proves
real installation — it now says exactly what it proves (the embed id
resolves; this also counts the page's own preview) and points at a
completed test estimate as the actual proof.

### UX copy corrections (preserving Phase 2, fixing accuracy)

- **Dashboard checklist**: "Add Tallyvis to your website" now reads
  `embedEverLoaded` (renamed, same underlying signal); "Run a test
  estimate" now reads `isActivated` directly (a real public submission),
  not "any quote exists" — tightening, not loosening, what counts as
  done.
- **Website install page** (`WebsiteInstallClient.tsx`): "Installation
  status" renamed to "Embed status"; its copy no longer says
  "Successfully detected," instead stating what's actually known ("your
  embed id resolves correctly... can't by itself confirm you've pasted
  the snippet on your real website") and pointing at a completed test
  estimate as the real proof. "Test it" 's final step now says to open
  Quotes (the real proof) instead of re-checking "Check now" (which, per
  the finding above, would already say "detected" for anyone who's ever
  viewed the page at all).
- Every other Phase 2 element — default-pricing messaging, required/
  recommended/optional labeling, the Wix/Squarespace/Webflow platform
  tabs, copy-to-clipboard, the live preview, and existing billing
  behavior — is unchanged.

### Minimal CEO visibility

Added to the EXISTING `/admin` overview page (`AdminOverview`, see ADR
0035), not a new page or dashboard:

- **Activation section**: activated-business count, activation rate
  (`activated / total`, `0` not `NaN` at zero businesses), and median
  time-to-activation — withheld (shown as "Not enough data" plus the raw
  sample size) below a minimum sample of 5 activations, so a tiny sample
  never produces false-precision. All computed in
  `services/admin.ts`'s `calculateActivationSummary`, a pure function
  (unit-tested directly, same pattern as the existing
  `calculateMrrBreakdown`) over `businesses.created_at`/`activated_at` —
  no new table.
- **Recent activity feed**: a `"business_activated"` event kind added to
  the EXISTING `listRecentActivityEvents` (derived from
  `businesses.activated_at IS NOT NULL`, same "derive from existing
  timestamp columns, not a dedicated event table" shape every other
  event kind there already uses) and `RecentActivityFeed.tsx`'s label
  map — one more row type, zero new UI components.

## Intentionally deferred

- Schema to record which embed load produced which quote, or a
  `quotes.source` column — superseded: stamping `activated_at` directly
  at `createQuotePublic` already gives causal correctness without it (see
  "Causal activation," section D).
- A persisted events/funnel table beyond what `businesses.created_at`/
  `activated_at` already support; any drop-off-STEP (vs. activated/not)
  analysis, which would need per-step event timestamps this phase
  deliberately didn't add.
- Server-persisted (vs. `sessionStorage`) checklist dismissal/resumability.
- A business-profile/pricing-setup "wizard" UX, industry templates beyond
  the existing `packages/config` vertical registry (9 entries, 8
  `"planned"`), or any change to the AI/pricing boundary.
- Email verification at signup.
- Distinguishing a real external website installation from the
  dashboard's own preview or a one-off test — not attempted; documented
  as a known, honest limitation instead (section G above).
- Human verification of the Wix/Squarespace/Webflow/GoDaddy install steps
  against real accounts.
- Any change to authentication, tenant isolation, billing entitlement,
  Stripe behavior, or the embed public/private boundary — all read, none
  modified.

## What this does NOT touch

`createQuote` (the dashboard's manual "New quote" flow), pricing save,
settings save, and every billing/subscription function are unchanged —
this phase only adds one new side effect inside `createQuotePublic`, after
its existing behavior completes, and reads elsewhere.
`OnboardingChecklist.tsx`'s "purely a guide, never gates a page" behavior
is unchanged. The dashboard tour, Founding Creator complimentary access,
and the entire public estimator wizard's own user-facing behavior
(`/estimate/*`, `/embed/[embedId]`) are unchanged — a real customer's
experience submitting an estimate is identical to before this phase.
