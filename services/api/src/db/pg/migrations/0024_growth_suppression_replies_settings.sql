-- Autonomous Growth Engine, Phase 1 -- part 3/3 (see
-- docs/decisions/0044-autonomous-growth-engine.md). Global suppression,
-- the manual reply log, global/compliance settings, and a real admin
-- audit-log table (this codebase had none -- /admin/activity derives a
-- feed from existing timestamp columns; this is a genuine new table).
-- Purely additive.

-- Application code never deletes a row here (spec sections 16/17 --
-- "must not allow accidental re-contact"). A suppression may be keyed by
-- email, domain, or both; growthEligibility.ts checks both independently.
CREATE TABLE growth_suppression (
  id TEXT PRIMARY KEY,
  email TEXT,
  domain TEXT,
  reason TEXT NOT NULL,
  source TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_growth_suppression_email ON growth_suppression(email) WHERE email IS NOT NULL;
CREATE INDEX idx_growth_suppression_domain ON growth_suppression(domain) WHERE domain IS NOT NULL;

-- Append-only -- inserting a row is what flips the lead's status (to
-- `replied` or `unsubscribed`) inside the SAME transaction, immediately
-- stopping all further automated touches for that lead (spec section 15).
-- classified_by is 'manual' in Phase 1 (no inbound-reply provider is
-- credentialed yet -- see growthProviders/replyDetection.ts); 'ai' is
-- supported by the schema for when a real classifier is added.
CREATE TABLE growth_replies (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES growth_leads(id),
  raw_text TEXT NOT NULL,
  category TEXT NOT NULL,
  confidence REAL,
  classified_by TEXT NOT NULL DEFAULT 'manual',
  received_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_growth_replies_lead_id ON growth_replies(lead_id);

-- Single global settings row (id is always the literal 'default') --
-- kill switch, rollout mode, and every configurable default threshold.
-- Never derived from an env var; transitions only through
-- growthSettings.ts's setGlobalRolloutMode (ADR 0044 adjustment #10).
CREATE TABLE growth_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  kill_switch_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  kill_switch_reason TEXT,
  kill_switch_set_by_user_id TEXT REFERENCES users(id),
  kill_switch_set_at TEXT,
  rollout_mode TEXT NOT NULL DEFAULT 'shadow',
  planning_conversion_rate REAL NOT NULL DEFAULT 0.01,
  target_customers_per_week REAL NOT NULL DEFAULT 1,
  sending_days_per_week INTEGER NOT NULL DEFAULT 5,
  complaint_rate_warning_threshold REAL NOT NULL DEFAULT 0.001,
  bounce_rate_warning_threshold REAL NOT NULL DEFAULT 0.05,
  min_sample_size_for_actual_rate INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT NOT NULL,
  CONSTRAINT chk_growth_settings_singleton CHECK (id = 'default')
);

-- Single compliance-config row. A campaign cannot become `active` while
-- this is unconfigured (spec section 18) -- enforced in growthCampaigns.ts.
CREATE TABLE growth_compliance_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  mailing_address_line1 TEXT,
  mailing_address_line2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  country TEXT,
  configured_at TEXT,
  CONSTRAINT chk_growth_compliance_settings_singleton CHECK (id = 'default')
);

-- Real admin audit-log table (spec section 27) -- covers every
-- rollout-mode/kill-switch change (ADR 0044 adjustment #10) plus the
-- rest of spec section 27's list (lead discovered/scored, contact
-- verified, email generated/queued/sent, reply received, follow-up
-- canceled, suppressed, converted, campaign paused, sending setting
-- changed).
CREATE TABLE growth_audit_log (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_user_id TEXT REFERENCES users(id),
  target_type TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_growth_audit_log_event_type ON growth_audit_log(event_type);
CREATE INDEX idx_growth_audit_log_target ON growth_audit_log(target_type, target_id);
CREATE INDEX idx_growth_audit_log_created_at ON growth_audit_log(created_at);

-- The singleton 'default' row for growth_settings/growth_compliance_settings
-- is created lazily, on first read, by repositories/growthSettings.ts
-- (INSERT ... ON CONFLICT DO NOTHING with an app-generated ISO timestamp)
-- rather than seeded here -- this schema's own convention is that every
-- timestamp comes from the application (`new Date().toISOString()`),
-- never a SQL date function, so a migration-time `now()` is deliberately
-- avoided.
