-- Marketing acquisition attribution (SEO Growth Engine phase 2 — see
-- docs/decisions/0044-acquisition-attribution.md). Deliberately a SEPARATE
-- table from `creator_referrals`: this answers "which marketing channel
-- brought this business" (SEO/organic, direct, a UTM-tagged campaign,
-- generic referral), not "which creator should be paid a commission."
-- Nothing here is ever read by `services/creatorCommissions.ts`, and
-- nothing in that system is ever read by this one.
--
-- NOTE: at the time this migration was written, a separate, not-yet-merged
-- branch (feature/self-serve-activation) independently claims migration
-- number 0021 for an unrelated `businesses.activated_at` column. Whichever
-- of the two branches merges second must renumber its migration file (and
-- update migrations.ts's MIGRATION_FILENAMES accordingly) — see this
-- phase's final report, "Branch Integration," for the full explanation.
-- This table is designed to join cleanly to `businesses.activated_at` by
-- `business_id` once that column exists, with no change needed here.

-- One row per business, written at most once (first-touch, immutable) —
-- the exact `UNIQUE(business_id)`-via-primary-key shape
-- `creator_referrals` already uses for the same "never silently
-- overwritten" guarantee. A business that signed up before this feature
-- shipped simply has no row here — never backfilled, never fabricated.
CREATE TABLE business_acquisition (
  business_id TEXT PRIMARY KEY REFERENCES businesses(id),
  -- A short classification label: 'organic_search' | 'direct' | 'referral'
  -- | an explicit utm_source value (e.g. 'creator-outreach', 'cold-email',
  -- 'linkedin') — computed once, server-side, by
  -- services/acquisitionAttribution.ts's classifySource, from whatever raw
  -- signals were available at signup. Plain TEXT, not an ENUM, matching
  -- this schema's existing convention (see creators.status's own comment).
  source TEXT NOT NULL,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  -- Hostname only (e.g. "google.com"), never a full referrer URL — see
  -- the ADR's "Organic search detection" section for why a full URL is
  -- rarely available cross-origin anyway, and why a hostname is all this
  -- needs.
  referrer_host TEXT,
  -- The first page on tallyvis.com (apps/web) this visitor's browser ever
  -- recorded, e.g. "/tools/window-cleaning-estimate-calculator" — lets
  -- Kyle see which SEO page actually produced a signup, not just "SEO" in
  -- the abstract.
  landing_path TEXT,
  -- When that first touch was captured client-side (apps/web), distinct
  -- from created_at below — mirrors creator_referrals' own
  -- first_observed_at/signed_up_at split.
  first_touch_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_business_acquisition_source ON business_acquisition(source);
