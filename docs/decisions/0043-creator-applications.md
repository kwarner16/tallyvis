# 0043 — Founding Creator Applications V1

## Status

Accepted. The INBOUND counterpart to the Founding Creator Outreach
Tracker (ADR 0042): a public application path so someone who discovers
TallyVis on their own can ask to join the Founding Creator Program,
without Kyle having to find and contact them first.

## Why this exists

Until now, the only way into the Founding Creator Program was Kyle
finding and contacting a prospect (the Outreach Tracker) or someone
emailing `hello@tallyvis.com`/filling out the old `/creators` page's
inline lead form (which only sent Kyle an email — no database row, no
admin queue, easy to lose in an inbox). This feature gives TallyVis a
real inbound path: discover TallyVis -> visit `/creators` -> click
"Become a Founding Creator" -> visit `/creators/join` -> submit -> lands
in an admin review queue Kyle cannot miss -> Kyle approves or rejects ->
approval safely creates a real creator through the EXISTING, unchanged
creator-creation logic.

This is APPLICATIONS ONLY. No creator self-service dashboard, no content
submission/verification, no automatic approval — see "Intentionally
deferred" below.

## Why separate from prospects and from creators

Three different populations, kept conceptually (and structurally)
distinct, per the brief's own instruction:

- `creator_prospects` (ADR 0042) — people Kyle is pursuing. Outbound.
- `creator_applications` (this ADR) — people asking to join. Inbound.
- `creators` (ADR 0040) — accepted, real program participants.

An application is never a prospect row and never a creator row itself.
Both an application and a prospect can, independently, eventually point
at the same `creators` row via their own `converted_creator_id` column —
but nothing in this feature merges or cross-references the two inbound/
outbound tables. If approving an application would collide with an
existing creator identity (today, in practice: a referral-code/slug
collision — `creators.email` carries no uniqueness constraint in the
existing system, and this feature does not add one), `createCreatorAdmin`
itself fails with a friendly error and the whole approval rolls back (see
"Approval architecture" below) — never a silent merge.

## Architecture

Mirrors the Outreach Tracker's shape, reusing rather than duplicating
wherever a direct line existed:

- **Migration** `0021_creator_applications.sql` — one new table,
  purely additive, no existing table changes shape.
- **Repository** (`repositories/creatorApplications.ts`) — same
  `TEXT`/ISO-string/`makeId()` conventions as every other table in this
  schema.
- **Service** (`services/creatorApplications.ts`) — every ADMIN-facing
  exported function independently re-checks `isAdminSession`, the same
  `requireAdmin` pattern every other admin service in this codebase
  establishes. The one public function, `submitCreatorApplicationPublic`,
  takes no session at all (it's the public form's entry point) and
  reuses `services/creatorProspects.ts`'s existing `normalizeEmail`/
  `isSafeHttpUrl`/`normalizeProfileUrl`/`parseFollowersApprox` helpers
  UNCHANGED rather than re-implementing URL/email normalization a second
  time (`parseFollowersApprox` gained an `export` keyword — its only
  change — to make this possible).
- **Config** (`packages/config/src/creatorApplications.ts`) — the status
  enum/labels and the fixed "Primary platform" option list, the same
  "policy/display constants live in packages/config" shape
  `creatorOutreachTracker.ts` already uses.
- **Public page**: `/creators/join`, in **apps/app**, not apps/web. This
  app is the only one with database access (see
  docs/decisions/0002-app-separation.md) — apps/web never imports
  `@tallyvis/api`. apps/web's `/creators` page links to it with a plain
  absolute URL (`CREATOR_JOIN_URL` in `apps/web/src/lib/urls.ts`), the
  same cross-app linking pattern `ESTIMATOR_URL`/`LOGIN_URL` already use.
  The join page has no `/admin` or `/dashboard` layout wrapping it (the
  root layout is bare) and is hand-styled with the same shared theme
  tokens (`@tallyvis/ui/theme.css`) apps/web's marketing pages use, so it
  visually matches without needing Container/Eyebrow/SectionHeading
  (apps/web-only marketing components apps/app never imported before).
- **Admin pages**: `/admin/creators/applications` (queue, tabbed by
  status) and `/admin/creators/applications/[id]` (detail/review),
  gated by the same `requireAdminContext()`. Integrated into the
  EXISTING `/admin/creators` header (a "Creator Applications" link,
  showing the live pending count) alongside the existing "Creator
  Outreach pipeline" link — no new top-level sidebar entry.

## Superseding the old inline lead form

The old `/creators#apply` section (`CreatorApplicationForm.tsx` +
`creatorApplicationActions.ts`, both in apps/web) only ever sent Kyle an
email via Resend — no database row, no admin queue, nothing to review
against. Per the brief's own stated lifecycle ("submit application ->
application enters admin review queue"), that email-only path is
superseded and removed entirely rather than left running alongside the
new one — two different inbound mechanisms writing to two different
places (an inbox vs. a reviewable queue) would be strictly worse than
one, and contradicts the "Kyle cannot miss the application" goal. The
`/creators` hero and `#apply` section CTAs now both point at
`/creators/join`.

## Public submission

`submitCreatorApplicationPublic` validates every field server-side
(name, email format, a fixed "Primary platform" enum — never free text
trusted as a platform — a required http(s)-only profile URL, required
content description; optional other-platform URLs, approximate
followers, and "why join") and inserts a `pending` row. It never:
creates a creator, activates anything, grants complimentary access,
creates Stripe data, or creates affiliate attribution. The confirmation
shown to the applicant never promises a response time TallyVis doesn't
actually guarantee, and explicitly states that submitting does not
itself grant access or acceptance.

Honeypot + a 30-second per-IP throttle (the same documented
single-process, cold-start-resetting limitation every other public form
in this codebase already has) live in the Next.js Server Action
(`apps/app/src/lib/creatorApplicationPublicActions.ts`), not the service
— consistent with where that logic already lived for the old
apps/web form, just relocated to the app that can actually reach the
database.

## Duplicate handling

Basic abuse/flood guard, not a fraud system: a **pending** application
with the same normalized email OR the same normalized/canonical profile
URL (the exact heuristics `creator_prospects` already established,
reused unchanged) is treated as "already in the queue," and no second
row is created. Critically, this check is scoped to `status = 'pending'`
only — a previously rejected (or already-approved) applicant can submit
again later; only an *unreviewed* duplicate is suppressed. The public
caller gets the exact same "Application received" confirmation whether
their submission was new or silently absorbed as a duplicate — nothing
distinguishes the two responses, so a public caller can never probe
whether a given email/profile URL already has a pending application on
file.

## Approval architecture

`approveCreatorApplicationAdmin` reuses `services/creators.ts`'s existing
`createCreatorAdmin` completely unchanged — no parallel creator-creation
logic was written, identical reasoning to ADR 0042's
`convertProspectToCreatorAdmin`. The new creator is created in
`createCreatorAdmin`'s own default (`"prospect"`) status; this function
never passes `status: "active"`, never touches complimentary access, and
never links a business. Activating a Founding Creator, granting
complimentary access, and linking their TallyVis business all continue
through the existing, completely unchanged `/admin/creators/[id]` admin
workflow — approving an application implies none of that automatically.

**Atomicity**: the whole operation — reading the application, calling
`createCreatorAdmin`, and linking the application via the repository's
conditional `UPDATE ... WHERE status = 'pending'` — runs inside one
`db.transaction(...)`, the exact same shape as ADR 0042's conversion. If
the conditional update loses a race (the application was reviewed by a
concurrent request moments earlier), or if `createCreatorAdmin` itself
fails (e.g. a referral-slug collision), the whole transaction rolls
back, undoing the just-created creator row too — never an orphaned
creator, never an approved application without a linked creator, never
a creator left behind by a partial transaction. A test proves the
rollback case using a genuine failure (a slug collision between two
applications approved to the same code), not a mock.

An application already reviewed (approved OR rejected) cannot be
approved or rejected again — both the service-level `status !== "pending"`
check and the repository's conditional `WHERE status = 'pending'` guard
this, the same defense-in-depth shape used throughout this codebase.

## Rejection

`rejectCreatorApplicationAdmin` sets `status = 'rejected'`,
`reviewed_at`, `reviewed_by_user_id`, and an optional internal
`admin_notes` — the row is never deleted, preserved for internal
history. No automatic email to the applicant in V1 (see "Intentionally
deferred").

## Dashboard metric

`AdminOverview.creatorApplications.pending` (a plain `COUNT(*) FROM
creator_applications WHERE status = 'pending'`) is added to the existing
`/admin` CEO dashboard's `getAdminOverview` — the one number the brief's
own language says must be "hard for Kyle to miss." Shown as its own
small "Creator applications" section with a direct link to
`/admin/creators/applications`, rather than folded into an unrelated
existing card. The same count also appears as a live badge on
`/admin/creators`'s own "Creator Applications" link. No other creator
metric (active creators, prospect counts) was added to the main CEO
dashboard — those already have a home on `/admin/creators` and
`/admin/creators/outreach` respectively, and duplicating them on the
overview page would be visual clutter the brief explicitly warned
against.

## Security

- Every admin-facing service function independently re-verifies
  `isAdminSession` — never trusts navigation/page-level gating alone.
- The public submission path validates every field server-side; the
  client's own HTML5 validation is never trusted alone.
- Profile/other-platform URLs are restricted to `http(s)` only
  (`isSafeHttpUrl`, reused unchanged from `creatorProspects.ts`) before
  ever being stored, and rendered with `target="_blank" rel="noopener
  noreferrer"` on the admin detail page.
- Submitted free text (name, content description, "why join") is never
  rendered as HTML — plain React text content throughout, so no stored
  value can inject markup.
- The admin application list/detail/notes are never reachable from any
  public route — only from `/admin/creators/applications`, behind
  `requireAdminContext()`.
- The public confirmation message is identical for a new vs. a
  duplicate-absorbed submission, so no public response ever reveals
  whether a given email or profile URL already has a pending
  application on file.

## What this does NOT touch

The existing `/admin/creators`, `/admin/creators/[id]`, and
`/admin/creators/outreach*` pages and every function in
`services/creators.ts`/`services/creatorProspects.ts` — all unchanged
(`creatorProspects.ts` gained exactly one `export` keyword, no behavior
change). The Founding Creator Program's commission/referral/attribution
rules (ADR 0040 and its V1.1 addendum) — unchanged. `hasComplimentaryAccess`,
activation, business linking — all still only ever triggered through the
existing admin UI, never automatically from an application's approval.

## Intentionally deferred

Per the brief's own explicit list: the creator self-service dashboard
(`/creator/dashboard`), self-service affiliate stats, content-URL
submission and admin verification, automatic monthly activity
verification, any social-platform API integration or scraping,
automatic follower-count sync, AI content verification, automatic
creator activation/complimentary-access/approval, automated creator
payouts, a creator messaging center, creator profile self-editing, and
any automated applicant-facing email (an application-received
confirmation to Kyle, a rejection notice to the applicant, etc. — V1's
only confirmation is the one shown in-browser at submission time). The
eventual intended future workflow — approved creator -> creator
dashboard -> affiliate link/stats -> content-URL submission -> admin
verification -> monthly active status — is explicitly NOT part of this
implementation.
