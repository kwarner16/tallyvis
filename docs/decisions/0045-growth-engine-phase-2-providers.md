# 0045 — Autonomous Growth Engine, Phase 2: real providers (Hunter + Gmail)

## Status

Accepted. Connects Hunter.io (lead discovery, contact enrichment, email
verification) and Google Workspace/Gmail (outbound sending, reply/bounce
detection) to the provider abstractions ADR 0044 already defined. This
phase explicitly does NOT redesign Phase 1's architecture — the single
eligibility gate (`evaluateOutboundEligibility`), the `growth_jobs`
durable queue, rollout-mode persistence/clamping, and the global kill
switch are all unchanged. The system remains in `shadow` by default and
was never switched to `limited_autonomous`/`normal` at any point during
this phase; no real outreach was sent and no real Hunter/Google
credentials were used — every test runs against a local fake HTTP server
standing in for both APIs (the same convention `stripeProvider.test.ts`/
`googleOAuth.test.ts` already established in this codebase), never the
live internet.

## Why this exists

Phase 1 shipped every provider interface with only a safe no-op
implementation (`manual`/`heuristic`/`template`/`dev`). The founder's
Phase 2 brief asks for the real providers behind those same interfaces —
Hunter for discovery/contacts/verification, Gmail for sending and reply
detection — while staying in Shadow/Approval mode and deferring any
production-sending decision to a later, explicit step.

## Architecture

### Two things Phase 1 did not anticipate, added additively

1. **OAuth credentials for Gmail.** `auth/googleOAuth.ts`/
   `services/googleAuth.ts` (the security-critical sign-in path —
   `openid email` scope, ID-token-only, no refresh token ever persisted)
   is completely untouched. A new, parallel OAuth client
   (`growthProviders/googleOAuthClient.ts`) requests offline access to
   `gmail.send`/`gmail.readonly` and persists an encrypted refresh token
   in a new table.
2. **Provider calls need DB access.** `sendGrowthOutboundEmail`/
   `pollInboundReplies` gained an additive `db` parameter (a real
   provider needs to look up/refresh a sending account's credential) —
   the smallest change that preserves Phase 1's "one resolve function,
   one call-through" shape. The `dev`/`manual` providers simply ignore it.

### Hunter.io (`growthProviders/hunterClient.ts`)

A small client for Hunter's documented v2 endpoints — Discover (company
search by query/location), Domain Search (contacts for a domain),
Email Finder (name+domain → likely email, wired but not yet called from
anywhere), Email Verifier. `HUNTER_API_KEY` is read in exactly one
place. Every exported function accepts an optional `baseUrl` override —
the local-fake-HTTP-server test seam, never a mocked `fetch`. Every
response is parsed defensively; an unexpected shape throws
`GrowthProviderError("provider-error")` rather than fabricating a result.

**Discovery → leads pipeline** (`services/growthDiscovery.ts`): a new
recurring job type `discover_leads` (same self-rescheduling shape as
`build_campaign_queue`) calls `discoverLeads()` and funnels every
candidate through `createGrowthLeadInternal` — a function extracted
from `growthLeads.ts`'s existing `createGrowthLeadAdmin` specifically so
there is exactly ONE place dedup (by normalized email OR domain) and
suppression-at-creation logic lives. A suppressed candidate is never
even created as a lead (`SkippedSuppressedCandidateError`). Two new
nullable `growth_campaigns` columns (`discovery_query`,
`discovery_location`) hold the search criteria; every existing campaign
has them `NULL` (discovery off) by default. A "Run discovery now" button
on the campaign page calls the identical function synchronously, for a
Shadow-mode smoke test.

**Contact enrichment** (`services/growthContactEnrichment.ts`) runs
inside the EXISTING `qualify_lead` job, immediately before scoring, for
any sales lead with no primary contact yet. Picks a contact by a fixed
priority order using ONLY Hunter's own `position`/`type` fields — owner/
founder > president > general manager > sales/ops > generic info@/
office@ — never a guessed address or fabricated name. With no usable
contact, the lead is left exactly as-is (no contact), which simply
scores it low and routes it to manual review/rejection, never invents
one to force a score.

**Email verification**: `hunterProvider` in `emailVerification.ts`
(exported `mapHunterStatus` for direct unit testing) maps conservatively
— only Hunter's `valid` becomes our `valid`; `invalid`/`disposable`
become `invalid`; `accept_all`/`webmail`/`unknown` all become `risky`
(held, never sent, by the existing `GROWTH_SENDABLE_VERIFICATION_RESULTS`
policy — unchanged). Cached in the existing `growth_email_verifications`
table with `provider: "hunter"`.

### Gmail outbound sending

`outboundSending.ts`'s `gmail` provider builds a raw RFC 2822 message
(deterministic `Message-ID` — already computed at touch-creation time
in Phase 1 — `In-Reply-To`/`References` chained to the lead's prior
touch for correct Gmail threading, a `List-Unsubscribe` header), base64url-
encodes it, and POSTs to `users.messages.send`. Before ever calling
Gmail, it confirms the connected account's email matches the sending
account's configured address — refusing otherwise (`not-configured`),
so a sending account can never silently end up authorized as the wrong
inbox.

**Idempotency is unchanged from Phase 1** — `growth_touches`' unique
`(lead_id, campaign_id, touch_number)` identity plus
`beginSendingGrowthTouch`'s conditional transition is what prevents a
double-send; Gmail has no send-side idempotency key of its own, and this
phase adds none. A new `reclaimStuckSendingGrowthTouches` sweep (run at
the top of every `growth-send` cron tick) moves any touch stuck in
`sending` for more than 10 minutes to `failed` for manual review, so a
crash between Gmail accepting a message and this app recording that fact
can never leave a touch silently stuck or silently re-attempted.

### Gmail reply + bounce detection (`services/growthGmailReplies.ts`)

Polling only — no Pub/Sub/push infrastructure, staying inside Phase 1's
existing cron-sweep architecture. For each connected sending account,
for each distinct Gmail thread among its sent touches from the last 30
days with no reply recorded yet, fetches the thread; a message newer
than our own counts as a genuine reply. `growth_replies` gained
additive, nullable provenance columns (`campaign_id`, `matched_touch_id`,
`sending_account_id`, `provider_thread_id`, `provider_message_id`) and a
partial unique index on `provider_message_id` so polling the same
message twice is a guaranteed no-op, never a duplicate row. Classification
is a small keyword heuristic (`classified_by: "heuristic"`) — explicitly
NOT an LLM call, and recording a reply NEVER triggers any automated
outbound reply; it only ever reuses the EXISTING "cancel every pending
touch, flip lead status" logic, unchanged from Phase 1.

**Bounce heuristic**: the sole authoritative signal is the latest
message's sender matching `mailer-daemon`/`postmaster` — a bounce-
sounding Subject alone is explicitly NOT sufficient (tested directly: a
message from the lead's own real address whose subject happens to
mention "mail delivery failed" is correctly classified as a normal reply,
never a bounce). This is a best-effort heuristic, not a guaranteed
detector — Gmail/Workspace has no formal bounce-webhook API the way a
dedicated ESP does; stated as a known limitation, never overclaimed.

### Approval-mode "approve and send" (genuinely missing from Phase 1)

Nothing in Phase 1 could ever promote a `drafted` touch except the
autonomous-mode auto-promotion inside `buildCampaignQueue` — there was
no way to ever send anything while in `approval` mode. New
`approveAndSendGrowthTouchAdmin` (`growthQueueBuilder.ts`) re-runs the
SAME `evaluateOutboundEligibility` gate (which already refuses while the
effective rollout mode is `shadow` — this function adds no separate mode
check of its own), promotes the touch with an admin-chosen sending
account, then immediately claims and sends it. A button on the Queue
page's drafted list.

### Deliverability page additions

Shows each sending account's real OAuth connection status (connected
email, scopes, connected-at) next to the EXISTING admin-recorded SPF/
DKIM/DMARC panel (unchanged — still the only thing
`getAutonomousRolloutBlockers` trusts), plus a new, genuinely live,
read-only DNS check (`services/growthDnsCheck.ts`: `dns.promises.
resolveTxt` for SPF on the domain and DMARC on `_dmarc.<domain>`; DKIM
checked only against Workspace's default `google._domainkey` selector,
explicitly labeled "best-effort, default selector only"). This is
informational only — it never auto-populates or auto-passes the admin-
recorded check the rollout blocker function reads, preserving "never
auto-claim true."

## Schema (migration `0025_growth_provider_integration.sql`)

Purely additive — no existing column changes type or meaning.
`growth_campaigns` gains `discovery_query`/`discovery_location`.
`growth_touches` gains `provider_thread_id` (indexed) and
`message_id_header` (uniquely indexed, for crash reconciliation).
`growth_replies` gains the five provenance columns described above. A
new table, `growth_sending_account_credentials` (one row per sending
account, unique on `sending_account_id`): `encrypted_refresh_token`,
a cached `encrypted_access_token`/`access_token_expires_at`,
`scopes_json`, `connected_google_email`, `connected_by_user_id`,
`connected_at`, `revoked_at`.

## Security considerations

- **Encryption at rest**: the Gmail refresh token — the one genuinely
  new sensitive secret this phase introduces, since it can send real
  email as the connected inbox for as long as it's valid — is AES-256-
  GCM encrypted (`growthProviders/credentialEncryption.ts`) with a key
  from `GROWTH_OAUTH_ENCRYPTION_KEY`, read in exactly that one file.
- **Least-privilege scopes**: `gmail.send` + `gmail.readonly` only —
  never `gmail.modify` (which would also allow marking read/adding
  labels/deleting), since this app never needs to do any of that.
- **Identity confirmation at connect time**: the OAuth callback calls
  Gmail's own `users.getProfile` and refuses the connection outright if
  the authorizing account doesn't match the sending account's configured
  email.
- **Admin-only OAuth routes**: `/api/growth/gmail-oauth/{start,callback}`
  both call `requireAdminContext()` — unlike the public sign-in OAuth
  routes, this flow can only ever be initiated by an already-authenticated
  admin, for one specific sending account (carried through the same
  state/PKCE cookie dance as the sign-in flow, in a deliberately
  separate cookie namespace).
- **No credential ever logged**: Gmail/Hunter error paths log only
  status codes and response bodies from the THIRD PARTY, never a token,
  key, or credential value.

## What this does NOT touch

`evaluateOutboundEligibility`'s logic, rollout-mode persistence/clamping,
the global kill switch, `growth_jobs`' claim mechanics, suppression/
unsubscribe handling, the manual (`heuristic`/`manual`/`dev`) providers
(still fully functional, still the default), the existing Sales Call
Tracker, Creator Outreach Tracker, admin dashboard, billing, or any
transactional email/SMS path. Transactional-email separation is
regression-tested directly: `growthProviders.test.ts` asserts none of
the Phase 2 provider files import anything from
`services/api/src/notifications/`.

## Intentionally deferred

- **Email Finder** (`hunterFindEmail`) is implemented in the client but
  not yet called from anywhere — Domain Search alone is the current
  contact-discovery path; wiring in a name-based fallback is future work.
- **Creator lead discovery** — explicitly out of scope per the brief;
  `leadDiscovery.ts`'s `hunterProvider.discoverCreatorLeads` returns
  nothing on purpose. The `creators@` sender can still be used by the
  Gmail outbound provider regardless.
- **Gmail push notifications (Pub/Sub)** — polling only, to avoid adding
  a new infrastructure class; revisit if poll latency becomes a problem.
- **Automatic DKIM selector detection** — only the Workspace default
  selector is checked; a customized selector requires manual
  verification in Google Admin Console.
- **Live Hunter/Gmail smoke testing** — nothing in this phase has been
  exercised against the real Hunter.io or Google APIs; see the
  deliverables writeup's GO/NO-GO matrix for exactly what that requires.
