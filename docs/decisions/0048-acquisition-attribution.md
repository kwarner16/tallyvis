# 0048 — Marketing acquisition attribution (SEO Growth Engine, phase 2)

**Status:** Accepted

## Context

Phase 1 of the SEO Growth Engine (see `docs/decisions/0028`'s SEO
foundation and the free pricing calculator shipped on this same branch)
gave Tallyvis its first real organic-acquisition surface. The next
problem is measurement: Tallyvis could not answer "which acquisition
source actually brings businesses that sign up" — there was no analytics
on `apps/web`, no capture of UTM parameters or referrer/landing-page
information, and no link between a business and how it found Tallyvis
(outside of the entirely separate Founding Creator Program referral
system).

This phase builds the smallest trustworthy first-touch attribution model
for an early-stage SaaS company — not a multi-touch attribution platform,
not a general analytics product.

## Marketing attribution vs. commission/referral attribution

These are deliberately two separate systems that may legitimately
disagree:

- **`creator_referrals`** (`docs/decisions/0040`) answers "which creator
  should be paid a commission for this business." First-click-wins, via a
  30-day `HttpOnly` cookie set on `app.tallyvis.com` at the moment a
  `tallyvis.com/r/<slug>` link is followed.
- **`business_acquisition`** (this phase) answers "which marketing
  channel was this business's first real touch with Tallyvis." First-
  touch-wins, captured from the first tallyvis.com pageview a browser
  ever makes.

A business can legitimately be "organic search, first touch" in one and
"referred by creator Ben" in the other — e.g. a visitor found Tallyvis via
Google, browsed for a few days, then later signed up through a creator's
link. Marketing attribution keeps the ORIGINAL organic touch (that's what
tells Kyle SEO is working); commission attribution correctly credits the
creator whose link was actually followed before signup (that's what
decides who gets paid). Neither system reads, writes, or overwrites the
other's data. `services/auth.ts`'s `signUp()` calls `attributeReferral`
and `attributeAcquisition` as two independent, separately-failing steps,
in that order, for documentation clarity only — the order has no effect
on either outcome.

## Attribution model

One table, `business_acquisition`, one row per business (`business_id
PRIMARY KEY`), written exactly once, immutable after that — mirrors
`creator_referrals`' own shape. Columns: `source` (a short derived
classification), `utm_source`/`utm_medium`/`utm_campaign`/`utm_content`/
`utm_term`, `referrer_host` (hostname only, never a full URL),
`landing_path` (the first tallyvis.com page the browser recorded),
`first_touch_at`, `created_at`.

**Why a separate table, not columns on `Business`:** keeps `Business`
(a core, frequently-read, tenant-authorization-relevant record — see
CLAUDE.md's module boundary rules) free of marketing-only columns, and
matches the existing `creator_referrals` precedent exactly rather than
inventing a second pattern for a conceptually identical "one attribution
fact about this business" relationship.

**Why ALL five UTM fields, including `content`/`term`:** each is a short,
already-bounded string that costs nothing extra to store once a visitor's
URL already contains it, and avoids a future migration the moment Kyle
starts running an ad campaign that differentiates creative via
`utm_content`. This is the one place this phase captures slightly more
than today's immediate need, deliberately, because the marginal cost is
near zero.

**`source` is computed once, server-side, at write time** (not
re-derived per dashboard query) by `services/acquisitionAttribution.ts`'s
`classifySource`, precedence:

1. An explicit `utm_source` always wins (lowercased, used verbatim as the
   source label) — a deliberately tagged link knows better than any
   inference. This is what lets new channels (creator outreach, cold
   outbound, a future paid campaign, a sales partner) show up correctly
   with zero code changes — just a UTM-tagged link.
2. A referring hostname matching a small, non-exhaustive search-engine
   allowlist (google./bing./duckduckgo./yahoo./baidu./yandex./ecosia./
   startpage.) → `"organic_search"`.
3. Any other referring hostname → `"referral"` (the hostname itself is
   kept in `referrer_host`, never collapsed away).
4. No signal at all → `"direct"` — itself a meaningful, honest
   classification, not a failure to classify.

**Every signup writes a row, including a bare "direct" one.** This
differs from `creator_referrals` (which simply has no row for a
non-referred business) because the acquisition table needs to answer "how
many businesses, total, came from each source" — if untracked signups and
genuinely-direct signups were both "no row," the admin view couldn't tell
them apart. A business that signed up before this feature shipped simply
has no row at all; this is distinguishable from (and never confused with)
a real "direct" row recorded after.

## Organic search detection — limitations

A referrer hostname is read from `document.referrer` in the browser, on
the FIRST tallyvis.com pageview only. This is a real signal, not proof:

- Most modern browsers already restrict cross-origin referrers to origin-
  only (no path/query) by default (`Referrer-Policy: strict-origin-when-
  cross-origin`) — which is actually fine for our purposes, since we only
  ever want the hostname.
- A privacy-focused browser, extension, or in-app browser can strip the
  referrer entirely, which looks identical to true direct traffic. There
  is no way to distinguish the two from this signal alone, and this
  system does not attempt to (no fingerprinting, no IP-based inference).
- The search-engine hostname allowlist is intentionally small and will
  miss real but less common search engines; those fall through to
  `"referral"` rather than `"organic_search"`.

This is accepted as an honest, bounded limitation rather than solved with
invasive techniques. See "Remaining measurement gaps" in this phase's
final report for the full list.

## Crossing the tallyvis.com → app.tallyvis.com boundary

Consistent with `docs/decisions/0040`'s choice to avoid a
`Domain=.tallyvis.com` shared cookie for referral attribution, this phase
does not introduce one either. Instead:

- `apps/web`'s `AttributionCapture.tsx` captures first-touch signals into
  `localStorage` (first-write-wins) on mount, and installs a single
  capturing `click` listener that appends the stored record as `tva_*`
  query parameters onto any link whose resolved origin is
  `app.tallyvis.com`, immediately before the browser navigates. This
  required zero changes to the many existing "Start free"/"Log in"
  links scattered across `apps/web` — a deliberate choice over editing
  each one individually.
- `apps/app`'s `/signup` page reads those `tva_*` params (if present) via
  `useSearchParams()` and carries them as hidden form fields — the exact
  same mechanism `?plan=` already uses to survive the password-signup
  form submission (see `signup/page.tsx`).
- `services/api`'s `signUp()` receives them as a plain, already-decoded
  `PendingAcquisitionAttribution` object (mirrors
  `PendingReferralAttribution`'s identical "decoding stays outside
  services/api" contract) and does all real sanitization/classification/
  persistence itself, after the business row commits.

**Google OAuth signup does not carry this.** The OAuth redirect round-trip
has no query-string mechanism available to carry it (the same limitation
`?plan=` already has today — Google signups never get plan
pre-selection either). `createAccountFromGoogle` still calls
`attributeAcquisition` with no pending data, so the table stays complete
(every business gets exactly one row), at the cost of a Google signup
that actually came from an organic/UTM-tagged visit being recorded as
"direct." This imprecision is accepted rather than building a transient
OAuth-state cookie to fix one secondary signup path — see "Remaining
measurement gaps."

## Privacy

No new cookie. `localStorage` only, first-party, same-origin, never sent
to a third party, read back only by Tallyvis's own servers at the moment
of signup. `docs/decisions/...`'s existing referral cookie disclosure in
the Privacy Policy is joined by a new paragraph describing this plainly
(what's captured, that it's measurement-only, that it's never sold or
used for cross-site profiling). Vercel Web Analytics (`@vercel/analytics`,
added to `apps/web` only) is cookieless and does not collect personal
data; it answers a different question (aggregate page visits/top pages)
than the server-side attribution model above (which answers "did THIS
business's signup trace back to that page"). No cookie-consent banner was
added — nothing introduced here is a tracking cookie.

## Migration numbering — a known collision

`feature/self-serve-activation` (a separate, not-yet-merged branch/
worktree, as of this writing uncommitted) independently claims migration
number `0021` for its own, unrelated `businesses.activated_at` column.
This phase's own next-available number, in THIS branch's own sequence, is
also `0021` (`0021_acquisition_attribution.sql`). Both are left as `0021`
in their respective branches; whichever branch merges to `main` second
must renumber its migration file (and the corresponding entry in
`migrations.ts`'s `MIGRATION_FILENAMES`) before that merge — a normal,
low-risk, five-minute rename, not a schema conflict, since neither
migration has been applied to any real database yet. No cherry-pick, no
recreation of the other branch's work was done here.

**Resolved during integration** (`integration/autonomous-growth`):
`feature/self-serve-activation` merged first and kept `0021_business_
activation.sql`. This phase's migration was renumbered to
`0022_acquisition_attribution.sql` (filename, `MIGRATION_FILENAMES`, and
the code comment in `repositories/businessAcquisition.ts`) — no change
to the SQL itself.

**Renumbered again during main-branch reconciliation**: neither of the
two numbers above survived contact with a THIRD, independently-developed
branch — the Creator Applications + Hunter-based outbound Growth Engine
— whose own `0021`–`0025` migrations were, by the time of this
reconciliation, already applied to the real production database. That
history is immutable, so `0021_business_activation.sql` and
`0022_acquisition_attribution.sql` moved to `0026_business_activation.sql`
and `0027_acquisition_attribution.sql` respectively — again a filename-
only rename, never a change to either migration's SQL. See
`docs/decisions/0046-growth-engine-evidence-grounded-qualification.md`'s
recovery report for the full reconciliation history. ADR numbers for this
phase and `0043-self-serve-activation-foundation.md` moved too, to `0048`
and `0047`, for the same reason.

## Branch integration: `businesses.activated_at`

This phase does not have access to `businesses.activated_at` (added by
`feature/self-serve-activation`, not merged into this branch). The
admin acquisition view and `listAcquisitionSummaryRows` are written so
that, once that column exists, adding it to one `SELECT` and one derived
count is the entire remaining change — no change to `business_acquisition`
itself, no backfill, no re-attribution. Until then, the admin view shows
business counts and active-subscription counts by source only.
