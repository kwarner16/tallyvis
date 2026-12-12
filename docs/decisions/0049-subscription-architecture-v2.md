# 0049 — Subscription architecture, billing, and free trials (TallyVis V2 Phase 3)

**Status:** Accepted

## Context

TallyVis V2 Phase 3 (2026-12) replaces the Phase 14/18/34-era commercial
and trial architecture ahead of a weekend relaunch and controlled
autonomous customer acquisition beginning 2026-12-14. Three problems
drove this phase, found during the audit that preceded it:

1. **New commercial pricing.** Starter/Growth/Pro move from $69/$159/$299
   to $29/$59/$99 per month ($290/$590/$990 annual — 2 months free),
   under owner direction.
2. **The trial required a card.** Phase 14's hardening pass
   (`0018-stripe-v1-hardening.md`) deliberately required Stripe Checkout
   (and a card) to start any trial, specifically to close a worse problem
   — a business with no subscription row at all got *unrestricted*
   product access (`hasProductAccess` returned `true` for `undefined`).
   The owner now wants a genuinely frictionless, no-card 30-day trial,
   which means that original loophole has to be closed a different way
   before the card requirement can be lifted.
3. **No AI usage metering existed.** `services/aiAnalysis.ts` had zero
   usage tracking of any kind — only a 5-minute, single-process, content-
   hash dedup cache meant to avoid redundant *identical* calls, not to
   bound real provider cost. Removing the card gate without first adding
   real metering would have made unbounded AI spend trivially cheap to
   trigger (sign up repeatedly, free Claude Vision calls forever).

## The entitlement state machine replaces scattered `hasProductAccess` checks

`services/entitlements.ts` is now the one place that answers "does this
business have access right now, and to how much AI." It resolves one of
nine states, in a fixed order: `complimentary` → `grandfathered` →
`no_record` → `trialing` → `trial_expired` → `past_due_active` →
`active` → `canceled` → `incomplete`. `hasProductAccess` in
`subscriptions.ts` is simplified to the single state-machine-adjacent
boolean it was already conceptually meant to be, and now returns `false`
for `undefined` — the loophole fix. `services/quotes.ts`'s two product-
access gates (`requireProductAccess`/`requirePublicProductAccess`) and
`services/aiAnalysis.ts`'s new usage check both read through this one
module; no surface re-derives its own notion of access.

### Reconciling the loophole fix with "never silently revoke legitimate access"

Flipping `undefined` from "full access" to "no access" would, naively,
instantly lock out every business that predates this phase and happens to
have no subscription row (there is no reason to believe this situation
is rare in production — it was never actively prevented before). Instead,
migration `0028_subscription_entitlements_and_trial.sql` adds
`businesses.legacy_access_grandfathered` and backfills it `TRUE` for
every row that exists at migration-apply time, with a fixed audit reason.
Every pre-existing business keeps working exactly as before with zero
manual review; only a business created *after* this migration must earn
access through a real trial or subscription. A later, explicit,
auditable correction for one business is `grant-legacy-access` (mirrors
`grant-admin`'s CLI shape) — never a silent code-level override.

## The no-card trial, and its own abuse vector

`startTrialForNewBusiness` runs inside the same transaction that creates
a business (`services/auth.ts`'s `signUp`, `services/googleAuth.ts`'s
Google signup) — a business and its trial decision commit atomically or
not at all. Eligibility is checked against a new `trial_grants` ledger
keyed by **normalized email**, deliberately not a foreign key and never
touched by `accountDeletion.ts`'s `deleteAllBusinessData` — so it
survives account deletion. Without this, "delete account, re-sign up with
the same email" would have been an unlimited free-trial-reset exploit,
especially dangerous once no card is required at all. An email that has
already claimed a trial gets a real account with no subscription row at
all, which correctly resolves to `no_record` — no access until a real
subscription exists.

This ledger protects the no-card DB trial specifically. It is a known,
accepted gap that `isTrialEligible` (the *Stripe-Checkout* trial-grant
check, unchanged from `0034-trial-eligibility.md`) still consults only
the subscription row's own `trialUsedAt`, not this ledger — so a deleted-
and-recreated business could still receive a second **card-required**
Stripe trial with a new card. This is a smaller residual risk than the
no-card case (it requires a real payment method each time) and was
deliberately left for a later pass rather than expanding this phase's
scope further; see the implementation report's "decisions made without
guidance" section.

## AI usage enforcement

`ai_usage_events` (one row per counted attempt, `UNIQUE(idempotency_key)`)
is written inside a `pg_advisory_xact_lock`-guarded transaction
(`repositories/aiUsage.ts`), the same lock pattern `db/pg/migrate.ts`
already established, scoped per `(businessId, countingScope)` so
different businesses never contend. `countingScope` is either the
trial's single `"trial"` bucket (one allowance for the whole 30 days, per
the brief) or the current UTC `"YYYY-MM"` month for a paid plan.

The idempotency key reuses `aiAnalysis.ts`'s existing content-hash dedup
key, bucketed to the same 5-minute window the in-process dedup cache
already uses: a retry of a request that failed within that window shares
the first attempt's key and is never double-charged (but is *not*
blocked from retrying); an identical request in a later window is a
genuinely new call to the paid provider and is charged again. The charge
happens before the provider call, on every real attempt regardless of
whether it later succeeds — Anthropic bills for tokens sent/received on
an attempt independent of whether `@tallyvis/ai`'s response validation
later accepts the result, so charging only on validated success would
undercount real spend.

The direct, un-embedded `/estimate` demo (`docs/decisions/0027`) has no
real business to meter against at all — `runAnalysisFor` treats
`businessId === undefined` as exempt from entitlement/usage enforcement
entirely, not as "business not found." Its cost exposure is bounded
instead by a best-effort per-IP throttle in `apps/app/src/lib/publicActions.ts`
(same documented single-process limitation as every other throttle in
this codebase, e.g. `creatorApplicationPublicActions.ts`).

## Annual billing and MRR correctness

`Plan` gains `annualPriceCents` (always exactly 10x monthly — 2 months
free) and a **separate** `stripeAnnualPriceEnvVar`, alongside **new**
monthly env var names (`STRIPE_PRICE_{STARTER,GROWTH,PRO}_MONTHLY`/
`_ANNUAL`) rather than repointing the original `STRIPE_PRICE_STARTER`/
`_GROWTH`/`_PRO` — an existing customer's Stripe subscription keeps
billing at its original real price regardless of what this config
contains; only a *new* Checkout session or Portal-driven plan change
ever picks up a different Price.

This introduced a real correctness bug in the existing MRR calculation:
`calculateMrrBreakdown` read `@tallyvis/config`'s `PLANS` monthly price
as the authoritative amount for every active subscription. Once `PLANS`'
own prices changed, an existing customer still paying $69/$159/$299 would
have been misreported as paying $29/$59/$99. Fixed by adding
`subscriptions.current_price_cents`/`billing_interval` (captured straight
off Stripe's real Price object via `billingWebhooks.ts`'s
`applyStripeSubscription`, with a best-effort immediate write from
`createCheckoutSessionForPlan` itself in the gap before the first
webhook lands), with `PLANS` now only the fallback for a row with no
captured price yet. An annual amount is normalized to its monthly
equivalent for the MRR total.

## What this phase does not change

`packages/pricing` is untouched — AI/entitlements still only ever produce
inputs to pricing or gate access to it, never a price.
`creatorCommissions.ts`'s `processInvoicePaid` already read Stripe's real
`invoice.amount_paid`, never a hardcoded plan price, so it needed no
change to stay correct under the new prices.
