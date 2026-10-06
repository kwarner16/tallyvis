-- Founding Creator Applications V1 (see
-- docs/decisions/0045-creator-applications.md). The INBOUND counterpart
-- to the Founding Creator Outreach Tracker (migration 0018): someone who
-- discovers TallyVis on their own applies at the public /creators/join
-- page, Kyle reviews the application in an admin queue, and approving
-- one safely creates/links a real `creators` row via the EXISTING,
-- unchanged `createCreatorAdmin` — the exact same reuse principle
-- `creator_prospects.converted_creator_id` already established for
-- outreach. Purely additive; no existing table changes shape.
--
-- Deliberately a SEPARATE table from `creator_prospects` — conceptually
-- different populations (Kyle pursuing someone vs. someone asking to
-- join), never merged. See the ADR's "Why separate from prospects" section.
--
-- No CHECK constraints, matching every other migration in this schema —
-- status/platform values are validated and enumerated in the application
-- layer (@tallyvis/config's isCreatorApplicationStatus/
-- isCreatorApplicationPlatform), the same shape creators.status/
-- creator_prospects.status already use.

CREATE TABLE creator_applications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  -- Lowercased/trimmed — the primary duplicate-detection key, same
  -- convention as creator_prospects.normalized_email.
  normalized_email TEXT NOT NULL,
  creator_or_brand_name TEXT NOT NULL,
  primary_platform TEXT NOT NULL,
  profile_url TEXT NOT NULL,
  -- Canonical host+path, only ever set from a profile_url that passed
  -- the same http(s)-only safety check creator_prospects already uses
  -- (services/creatorProspects.ts's normalizeProfileUrl, reused
  -- unchanged) — the secondary duplicate-detection key.
  normalized_profile_url TEXT,
  -- JSON array of additional safe http(s) URLs — this schema's existing
  -- `*_json` TEXT-column convention (0001_core.sql's own comment).
  other_platforms_json TEXT NOT NULL DEFAULT '[]',
  content_description TEXT NOT NULL,
  followers_approx INTEGER,
  why_join TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_notes TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  reviewed_by_user_id TEXT REFERENCES users(id),
  -- Set exactly once, by approveCreatorApplicationAdmin, inside the SAME
  -- transaction that creates the real creators row — see that
  -- function's own comment for why this prevents both an orphaned
  -- creator (on a lost race) and a double approval of the same
  -- application. UNIQUE: a given real creator can be the approval
  -- target of at most one application, ever.
  converted_creator_id TEXT REFERENCES creators(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_creator_applications_converted_creator_id ON creator_applications(converted_creator_id) WHERE converted_creator_id IS NOT NULL;
CREATE INDEX idx_creator_applications_normalized_email ON creator_applications(normalized_email);
CREATE INDEX idx_creator_applications_normalized_profile_url ON creator_applications(normalized_profile_url);
CREATE INDEX idx_creator_applications_status ON creator_applications(status);
CREATE INDEX idx_creator_applications_created_at ON creator_applications(created_at);
