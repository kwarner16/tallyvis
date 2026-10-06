# 0046 — Autonomous Growth Engine, Phase 1

## Status

Accepted. An internal, admin-only lead-generation and outbound-email
system — discovery, qualification, verification, campaigns, a durable
job queue, email generation, sending, replies, suppression, compliance,
and analytics — built to the founder's own 34-section spec plus 14
follow-up architecture adjustments requested before implementation
began. The spec explicitly separates *building the system* from
*connecting real external services*: "We will configure providers, DNS,
sending identities, lead sources, and production rollout in a separate
verification step. Build the system first." This ADR describes what was
built; the GO/NO-GO checklist at the end of the companion deliverables
writeup is the honest account of what is NOT yet safe to run
autonomously.

The single rule every other decision in this document serves: the
system must default to the safest rollout mode (`shadow`) and must be
architecturally incapable of double-sending, bypassing suppression, or
drifting into a more autonomous rollout mode without an explicit,
validated admin action.

## Why this exists

Tallyvis wants roughly 1-2 new paying customers/week without the
founder having to manually discover every lead. Recon of the existing
repo before writing any code found two very recent features — the Sales
Call Tracker (ADR 0041) and the Founding Creator Outreach Tracker (ADR
0042) — that are near-exact templates for an internal admin tool of this
shape, and reused their conventions directly: one migration file per
feature area, hand-written parameterized SQL repositories (`makeId()`,
snake↔camel mapping), services with a private `requireAdmin()` re-check
in every exported function, enums in `packages/config`, admin pages
gated by `requireAdminContext()`, and the shared paste/CSV tokenizer
(`services/tabularImportParsing.ts`). The Creator Outreach Tracker's
"convert prospect → real entity" pattern
(`convertProspectToCreatorAdmin`: one `db.transaction`, a conditional
`UPDATE ... WHERE x IS NULL`, a partial unique index as the DB-level
backstop, reusing existing creation logic unchanged) is the template
this ADR's own lead→Business/Creator conversion follows.

Two things genuinely did not exist anywhere in this repo and had to be
built from scratch: a background-job/cron infrastructure (confirmed
explicitly absent in ADR 0031 and `customerSms.ts`'s own comment) and a
real admin audit-log table (`/admin/activity` derives a feed from
existing timestamp columns rather than a dedicated table).

## Architecture

### Durable job queue, not cron-routes-that-scan (adjustment #1)

A new `growth_jobs` table is the single durable work queue. Every
`apps/app/src/app/api/cron/growth-*` route is a thin, `CRON_SECRET`-
verified trigger (`apps/app/src/lib/growthCronAuth.ts`) that calls
exactly one function in `services/growthCron.ts` — no cron route ever
scans or mutates business rows itself. Claiming uses Postgres
`FOR UPDATE SKIP LOCKED` (`repositories/growthJobs.ts`'s
`claimGrowthJobRows`) so two concurrent cron invocations can never claim
the same row, and a `lock_expires_at` lease lets a crashed/timed-out
run's claim be reclaimed automatically — giving idempotency, retry
tracking, bounded batches, concurrency safety, and crash recovery in one
mechanism. `job_type` covers `qualify_lead`, `verify_email`,
`build_campaign_queue` (a recurring per-campaign sweep that re-enqueues
its own next run as a new row on success, so history stays in the
table), and `schedule_followup`.

`send_touch` and `poll_replies` are deliberately **not** `growth_jobs`
rows in this implementation. `growth_touches` already has its own
`FOR UPDATE SKIP LOCKED` claim mechanism
(`claimDueGrowthTouches`/`beginSendingGrowthTouch`) which is a more
direct DB-level idempotency guarantee for the one operation where that
matters most — sending — and is described in its own section below.
`poll_replies` has nothing to claim under the `manual` inbound-reply
provider (it always returns zero results), so the `growth-replies` cron
route calls `runGrowthRepliesPoll()` directly; both job types remain
valid in the schema/config for when a real provider exists.

### DB-level duplicate-send protection (adjustment #3)

`growth_touches` — which IS the email queue entry and the send-history
record, its lifecycle (`drafted → queued → claimed → sending → sent/
delivered/bounced/failed/canceled`) being the queue state — has
`UNIQUE (lead_id, campaign_id, touch_number)`. A retry reuses the SAME
row; it can never produce a second row for the same logical message.
Immediately before a provider is ever called, `beginSendingGrowthTouch`
does a conditional `UPDATE growth_touches SET status = 'sending' WHERE
id = $1 AND status = 'claimed'` — if that affects 0 rows (already sent/
canceled by a concurrent run), the send is aborted as a no-op. Two
layers back each other up: the unique index at creation time, the
conditional transition at send time.

### One authoritative eligibility gate (adjustment #2)

`services/growthEligibility.ts`'s `evaluateOutboundEligibility(db, {
leadId, campaignId, sendingAccountId?, touchNumber })` is the ONLY place
every one of these checks is written: global kill switch, effective
rollout mode (the less autonomous of global/campaign), campaign active,
compliance address configured, lead qualification status and score vs.
the campaign's threshold, already-converted state, suppression (checked
against EVERY contact of the lead, not just the primary, plus the
lead's domain), email verification result, max touches, min days
between touches, an idempotency re-check against prior touches, sending-
account enabled/outbound-enabled/cooldown/daily-limit, campaign daily
cap, a global daily cap (the sum of every enabled sending account's own
daily limit — see "What this does NOT touch"), and allowed day/send
window. Every send path — the queue builder's `drafted → queued` auto-
promotion, the send processor's final pre-send check, and the admin
dry-run preview — calls this function; none re-implements any check
inline. There is no bypass/override path: "Approval" mode is an
*additional* gate stacked on top of this function, never a way around
it.

### Lead vs. contact point (adjustment #4)

A lead may have more than one email address. `growth_lead_contacts` is
the real, only store of them (`services/growthLeadContacts.ts` owns
every write). `growth_leads.primary_contact_email`/
`primary_normalized_email` are a denormalized cache of the row with
`is_primary = true`, kept in sync on every contact write so existing-
shaped queries/UI stay simple. **Tradeoff, stated explicitly**: Phase
1's sending/eligibility logic only ever sends to the primary contact —
the multi-contact table exists so a future "send to the best of several
contacts" feature needs no migration. Suppression is checked against
every contact of a lead (`listGrowthLeadContactsGroupedByLeadId`), plus
separately by domain, so adding a second, unsuppressed address can never
make an otherwise-suppressed company sendable again.

### Lead discovery stays provider-driven (adjustment #5)

`growthProviders/leadDiscovery.ts`'s only implementation,
`manualOnlyProvider`, always returns zero results. The Leads page's own
copy states plainly that discovery is unavailable without a configured
provider. CSV/paste import (`services/growthImport.ts`, reusing
`tabularImportParsing.ts`) is the only way leads enter the system in
this phase — no scraping of any kind was written.

### Email generation stores evidence (adjustment #6)

`growth_leads.personalization_facts_json` is a structured array —
`{ fact, sourceType, sourceUrl?, retrievedAt, confidence? }[]` — added
one at a time via the admin UI (`addPersonalizationFactAdmin`), never
bulk-invented. `growthProviders/emailGeneration.ts`'s `template`
provider (the only implementation — no live LLM call in this phase) only
ever uses a fact from that array for its one personalization line; with
no usable fact it falls back to a generic-but-relevant opener
(`"I came across {company} while looking at window cleaning companies
in your area."`). Every generated `growth_touches` row stores exactly
which fact backed it (`personalization_facts_used_json`) for
traceability. The provider also hard-rejects a small list of banned hype
words (`revolutionary`, `game-changing`, `guaranteed`, `massive roi`,
`incredible company`) — spec section 11's own list.

### Structural separation from transactional email (adjustment #7)

`growthProviders/outboundSending.ts` never imports anything from
`services/api/src/notifications/` and has **no fallback branch** to that
package's `sendEmail()`. Its only real implementation is `dev`
(console-log, mirroring `notifications/providers/dev.ts` exactly); a
`gmail` provider is an explicit stub that throws `GrowthProviderError
("not-configured")`, the same fail-closed shape
`notifications/sms/providers/twilio.ts`'s `SMS_A2P_APPROVED` gate
already establishes. `services/growthSendingAccounts.ts` additionally
refuses to register a sending account whose email shares a domain with
TallyVis's own transactional `EMAIL_FROM_ADDRESS`.

### No engagement tricks (adjustment #8 — rejected, not deferred)

See "Explicitly rejected" below.

### Creator vs. sales funnels stay distinct (adjustment #9)

`growth_campaigns.lead_type` (`sales`|`creator`) discriminates
campaigns throughout; scoring signals are two separate constant tables
in `packages/config/src/growthEngine.ts`
(`GROWTH_SALES_SCORING_SIGNALS`/`GROWTH_CREATOR_SCORING_SIGNALS`), never
one generic scorer. `growth_leads` has a real
`CHECK (converted_business_id IS NULL OR converted_creator_id IS NULL)`
constraint — a lead can be converted to at most one kind of entity,
ever. `services/growthConversion.ts`'s `convertGrowthLeadToCreatorAdmin`
reuses `services/creators.ts`'s `createCreatorAdmin` completely
unchanged (the exact `convertProspectToCreatorAdmin` pattern);
`linkGrowthLeadToExistingBusinessAdmin` only ever links to an existing
`Business` created through the existing signup flow — Growth Engine
never creates a `Business`/`Customer`/`Subscription` row itself.

### Rollout mode: DB-persisted, explicit-transition-only (adjustment #10)

`growth_settings.rollout_mode` (global) and `growth_campaigns.rollout_mode`
(per-campaign) are the only sources of truth for how autonomous the
system currently is — never derived from an environment variable or
deploy state. `setGlobalRolloutModeAdmin`/`setGrowthCampaignRolloutModeAdmin`
are the only functions that change them, and both: require an explicit
admin session plus a non-empty reason string; clamp a campaign to never
exceed the global mode's autonomy rank (`rolloutModeRank` in
`packages/config`); for a target of `limited_autonomous`/`normal`,
re-run `getAutonomousRolloutBlockers()` (the SAME compliance/provider/
deliverability checks the eligibility gate depends on) and reject the
transition if anything is missing; and write a row to the new
`growth_audit_log` table either way. A missing env var can only ever
make a provider throw `not-configured` (blocking sends) — it can never
change `rollout_mode` itself, by construction (no code path reads an env
var to decide rollout mode).

### Dry-run preview (adjustment #11)

`previewOutboundBatchAdmin` runs every candidate lead for a campaign
through the exact same `evaluateOutboundEligibility` the real send path
uses, without creating or transitioning any `growth_touches` row, and
returns eligible/blocked-with-reasons for each. Rendered on every
campaign's detail page. Because it is a thin wrapper around the one
real gate, it structurally cannot drift out of sync with what sending
actually does.

### Conservative goal calculator (adjustment #12)

`growth_settings.min_sample_size_for_actual_rate` (default **30**)
gates whether `getGoalCalculatorResultAdmin` ever shows an "Actual"
conversion rate instead of the configured planning assumption. "Sample"
is leads contacted at least 30 days ago (a resolved-outcome cutoff, so a
lead contacted yesterday can't silently depress the observed rate before
it's had a chance to convert). Below the threshold the UI always shows
"Insufficient historical data — using planning assumption," clearly
labeled ESTIMATED; above it, labeled ACTUAL. Documented rationale: under
~30 trials a single conversion swings the observed rate by several
percentage points, enough to make a derived "required leads/week" number
noise rather than a plan.

### No auto-scaling of volume (adjustment #13)

`services/growthAnalytics.ts` has no import of any campaign-mutation
function — it is structurally incapable of changing a campaign's caps.
It computes and displays "at the current observed/planning conversion
rate, approximately X qualified contacts/week would be required," full
stop. A test (`growthEngine.test.ts`) asserts running the goal
calculator never changes a campaign's `dailyCap`/`perSenderCap`.

### Production readiness checklist (adjustment #14)

See the companion deliverables writeup's GO/NO-GO table. The system's
rollout mode defaults to, and in this environment can only ever reach,
`shadow` — `limited_autonomous`/`normal` are blocked by
`getAutonomousRolloutBlockers` until a real outbound provider exists
(there is none in this codebase yet), which no admin action or
environment variable can route around.

## Schema (migrations `0022_growth_leads_campaigns.sql`,
`0023_growth_sending_and_jobs.sql`,
`0024_growth_suppression_replies_settings.sql`)

No `CHECK` constraints on enum-shaped text columns, matching every other
migration in this schema — values are validated/enumerated in
`packages/config/src/growthEngine.ts`. The two `CHECK` constraints that
DO appear (`growth_leads`' single-conversion-target, the two settings
tables' singleton-id guards) are real structural invariants, not enum
validation.

**`growth_campaigns`** — name, lead_type, active, rollout_mode,
qualification_threshold, sender_pool_json, daily_cap, per_sender_cap,
allowed_days_json, send_window_start/end, timezone_strategy,
follow_up_sequence_json, max_touches, min_days_between_touches.
`stop_on_reply`/`stop_on_unsubscribe`/`stop_on_bounce` are deliberately
NOT columns — spec section 6 lists them as campaign config, but they are
hard-coded, always-true invariants enforced once, centrally, in
`growthEligibility.ts`, never a per-campaign toggle that could be
misconfigured off.

**`growth_leads`** — every field in spec section 2, plus
`primary_contact_email`/`primary_normalized_email` (adjustment #4),
`unsubscribe_token_hash` (unused — see `growth_touches` below for why
the real one lives there instead), `converted_business_id REFERENCES
businesses(id)`, `converted_creator_id REFERENCES creators(id)`, the
single-conversion-target `CHECK`, partial unique indexes on each
`converted_*` column and on `primary_normalized_email`.

**`growth_lead_contacts`** — the real multi-contact store (adjustment
#4); a partial unique index enforces at most one `is_primary = true`
row per lead.

**`growth_touches`** — the combined queue/send-history table described
above, with `UNIQUE (lead_id, campaign_id, touch_number)` and a
per-touch `unsubscribe_token_hash` (see "Unsubscribe" below).

**`growth_sending_accounts`**, **`growth_deliverability_checks`**
(admin-recorded, never auto-claimed true — spec section 9),
**`growth_email_verifications`** (a cache keyed by normalized email so
the same address is never re-verified needlessly — spec section 5).

**`growth_jobs`** — the durable job queue (adjustment #1).

**`growth_suppression`** (app code never deletes a row — spec sections
16/17), **`growth_replies`** (append-only; inserting a row flips the
lead's status inside the same transaction — spec section 15),
**`growth_settings`** and **`growth_compliance_settings`** (singleton
rows, `id = 'default'`, created lazily on first read with an
app-generated ISO timestamp rather than seeded by the migration itself —
this schema's own convention is that no timestamp ever comes from a SQL
date function), **`growth_audit_log`** (a genuinely new table — spec
section 27, plus every rollout-mode/kill-switch change).

## Unsubscribe (spec section 17)

Token generation/hashing mirrors `services/passwordReset.ts`'s
`randomBytes(32).toString("base64url")` + SHA-256 hash-at-rest pattern
exactly, but the hash is stored **per touch**, not per lead
(`growth_touches.unsubscribe_token_hash`), so every historically-sent
email keeps a permanently valid link without ever needing to recover a
raw token after the fact. `/growth-unsubscribe/[token]`
(`apps/app/src/app/growth-unsubscribe/[token]/page.tsx`) is a public,
unauthenticated Server Component — visiting the link IS the action, and
it is idempotent. `handleGrowthUnsubscribeToken` sets the lead to
`unsubscribed`, cancels every pending touch, and adds the contact to the
global suppression list, all before returning.

## Provider abstractions (`services/api/src/growthProviders/`)

`leadDiscovery.ts`, `emailVerification.ts`, `emailGeneration.ts`,
`outboundSending.ts`, `replyDetection.ts`, shared `types.ts`
(`GrowthProviderError`, deliberately a separate class from
`NotificationError` so a `catch` can never conflate a transactional-
email failure with a Growth Engine one). Each mirrors
`notifications/sms/index.ts`'s shape: one `resolve*()` reading its own
env var in exactly one place, one exported call-through function,
dev/manual/heuristic/template-only implementations in this phase.

## Import format

CSV/paste, reusing `services/tabularImportParsing.ts` unmodified
(`services/growthImportParsing.ts` is a third thin wrapper around it,
alongside the existing Sales/Creator ones). Columns: Company Name,
Contact Name, Email, Phone, Website, City, State, Source. Duplicate
detection is primarily normalized-email, with an exact company-name
match surfaced as "possible duplicate" only (never auto-merged) — the
same two-tier shape `salesProspects.ts`/`creatorProspects.ts` already
established. The commit path always re-parses and re-classifies the raw
text server-side, never trusting what the browser previewed.

## Lead attribution (spec section 25) — V1 scope

Automatic attribution is by normalized **email match only**: when a
business signs up (`services/auth.ts`'s `signUp`, right after the
existing `attributeReferral` call), `attributeGrowthLeadOnBusinessSignup`
looks for a not-yet-converted sales lead whose primary contact email
matches the new owner's, and if found, links it with the same
conditional-update + partial-unique-index atomicity as everywhere else
in this ADR. `linkGrowthLeadToExistingBusinessAdmin` covers the manual
case (business signed up with a different email than the one contacted).
**No click-tracking/UTM/cookie infrastructure was built** — unlike the
richer creator-referral slug+cookie system, which remains the model for
a future, more sophisticated attribution pass.

## Admin UI (`apps/app/src/app/admin/growth/`)

A new top-level "Growth" nav entry in `AdminShell.tsx` (its own
unrelated domain, same precedent as "Sales"). `admin/growth/layout.tsx`
adds a sub-nav strip; every page still sits behind the parent
`/admin/layout.tsx`'s `requireAdminContext()`, and every
`services/growth*.ts` function independently re-checks admin access
again underneath. Pages: Overview (funnel + goal calculator, ACTUAL vs.
ESTIMATED clearly labeled), Leads (list/detail/import), Campaigns
(list/detail, including the dry-run preview), Queue, Replies,
Follow-ups, Senders (+ deliverability-check recording), Suppression,
Deliverability (the readiness checklist), Analytics, Settings (kill
switch front and center, rollout-mode transition, compliance address,
planning assumption).

## Background jobs

`apps/app/vercel.json` (new file — this Vercel project, `tallyvis-app`,
had none). Cron schedules are conservative: `growth-qualify`/`-verify`/
`-queue` every 3 hours staggered 15 minutes apart; `growth-send`/
`-followups` hourly within an approximate 9am-6pm US-Eastern window
(UTC 13-22, Mon-Fri — **server/UTC time, not per-recipient timezone**,
see "Intentionally deferred"); `growth-replies` hourly though inert
under the `manual` provider. Every route is a thin trigger into
`services/growthCron.ts` — see adjustment #1 above.

## Explicitly rejected (not deferred — adjustment #8)

Not built, and not planned, regardless of future provider credentials:
open/click tracking pixels, fake reply/engagement simulation, redirect-
based click tracking, sender-identity rotation to evade reputation
systems, or any other technique designed to manipulate deliverability
systems rather than earn real sending history. Primary funnel metrics
are delivered → reply → positive reply → demo/trial → paid.

## What this does NOT touch

`packages/pricing` is completely untouched — Growth Engine never
computes or claims a dollar amount; `services/ai` is untouched;
existing transactional email/SMS, authentication, billing, creator
program, sales call tracker, and admin dashboard functionality are all
unmodified except for the one, additive hook in `services/auth.ts`'s
`signUp` (same post-commit, error-swallowed shape as the existing
`attributeReferral`/`notifyAdminOfNewSignup` calls) and the new "Growth"
nav entry in `AdminShell.tsx`. The full existing test suite (766 tests
before this phase's own 18 new ones) passes unmodified except for one
pre-existing stale assertion in `migrations.test.ts`'s table list, fixed
here to include both the Growth Engine's tables and `creator_applications`
(a gap from an already-merged, unrelated feature, found and fixed as
part of keeping the suite green, not caused by this phase). The global
daily send cap is deliberately NOT its own `growth_settings` column —
it's computed as the sum of every enabled sending account's own
`daily_limit`, so there's no second number that could silently drift
out of sync with the per-account limits that actually bound real sends.

## Intentionally deferred

- **Real lead discovery provider** (directory/search-API/creator-
  discovery) — `leadDiscovery.ts`'s interface is ready; only the
  `manual` (zero-result) implementation exists.
- **Real email verification API** — only a DNS-MX-record heuristic
  exists; no mailbox-existence check, no disposable-domain list, no SMTP
  handshake.
- **Real LLM-based email generation** — only the deterministic
  `template` provider exists, by design (spec section 11's own
  instruction for this phase).
- **Real Google Workspace/Gmail (or other) outbound sending provider**
  — only `dev` (console-log) exists; `gmail` throws `not-configured`.
- **Real inbound-reply provider** (IMAP/webhook) — only `manual`
  (Kyle logs a reply by hand) exists.
- **UTM/click-based lead attribution** — V1 is email-match only.
- **An analytics rollup/snapshot table** — metrics are computed on
  demand ("fetch flat rows, aggregate in JS"), matching
  `repositories/admin.ts`'s established convention; revisit if this
  becomes slow at real data volume.
- **Live SPF/DKIM/DMARC verification** — results are admin-recorded,
  never fetched/verified by this system.
- **Recipient-local send-window timezone** — the send window check
  currently uses server (UTC) time only; no per-lead timezone field
  exists yet to do better.
- **An inbound Twilio-style STOP/HELP-equivalent for email** — not
  applicable to email the way it is to SMS; the real unsubscribe link
  is the email-appropriate equivalent and is implemented.
