-- Autonomous Growth Engine, Phase 1 -- part 1/3 (internal lead-gen/
-- outbound-email system; see docs/decisions/0046-autonomous-growth-engine.md).
-- Campaigns, leads, a lead's contact points, and the append-only outbound
-- "touch" history that doubles as the email queue. Purely additive; no
-- existing table changes shape.
--
-- No CHECK constraints on enum-shaped text columns below, matching every
-- other migration in this schema -- values are validated/enumerated in the
-- application layer (@tallyvis/config's growthEngine.ts), the same shape
-- creators.status/sales_calls.outcome already use. The two CHECK
-- constraints that DO appear below are not enum validation -- they are
-- real structural invariants (mutual exclusivity, a stable message
-- identity) that belong at the database layer.

CREATE TABLE growth_campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lead_type TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  -- DB-persisted, explicit-transition-only (ADR 0046 adjustment #10) --
  -- never derived from an env var or deploy state. Clamped at the
  -- application layer to never be more autonomous than
  -- growth_settings.rollout_mode (see growthCampaigns.ts).
  rollout_mode TEXT NOT NULL DEFAULT 'shadow',
  qualification_threshold INTEGER NOT NULL DEFAULT 65,
  -- JSON array of growth_sending_accounts ids this campaign may send
  -- from -- this schema's existing `*_json` TEXT-column convention
  -- (0001_core.sql's own comment): always round-tripped through
  -- JSON.stringify/parse in the app, never queried into via SQL.
  sender_pool_json TEXT NOT NULL DEFAULT '[]',
  daily_cap INTEGER NOT NULL DEFAULT 10,
  per_sender_cap INTEGER NOT NULL DEFAULT 10,
  -- JSON array of weekday ints (0=Sunday..6=Saturday) this campaign may send on.
  allowed_days_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  send_window_start TEXT NOT NULL DEFAULT '09:00',
  send_window_end TEXT NOT NULL DEFAULT '17:00',
  timezone_strategy TEXT NOT NULL DEFAULT 'sender',
  -- JSON array of { touchNumber, offsetDays } -- see GROWTH_DEFAULTS.defaultFollowUpOffsetsDays.
  follow_up_sequence_json TEXT NOT NULL DEFAULT '[{"touchNumber":1,"offsetDays":0},{"touchNumber":2,"offsetDays":4},{"touchNumber":3,"offsetDays":11}]',
  max_touches INTEGER NOT NULL DEFAULT 3,
  min_days_between_touches INTEGER NOT NULL DEFAULT 3,
  -- stop_on_reply/stop_on_unsubscribe/stop_on_bounce are deliberately NOT
  -- columns here -- spec section 6 lists them as campaign config, but ADR
  -- 0044 hard-codes them as always-true invariants enforced once,
  -- centrally, in growthEligibility.ts (adjustment #2) rather than a
  -- per-campaign toggle that could be misconfigured off.
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_growth_campaigns_lead_type ON growth_campaigns(lead_type);
CREATE INDEX idx_growth_campaigns_active ON growth_campaigns(active);

CREATE TABLE growth_leads (
  id TEXT PRIMARY KEY,
  lead_type TEXT NOT NULL,
  company_name TEXT,
  contact_name TEXT,
  first_name TEXT,
  last_name TEXT,
  title TEXT,
  -- Denormalized copy of the lead's primary growth_lead_contacts row,
  -- kept in sync by growthLeadContacts.ts on every contact write (ADR
  -- 0044 adjustment #4 -- a lead may have more than one contact email;
  -- these two columns exist so existing-shaped queries/UI stay simple
  -- while still sending only to one address in Phase 1).
  primary_contact_email TEXT,
  primary_normalized_email TEXT,
  domain TEXT,
  website TEXT,
  phone TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  industry TEXT,
  business_type TEXT,
  source TEXT,
  source_url TEXT,
  discovery_method TEXT,
  discovered_at TEXT NOT NULL,
  lead_score INTEGER,
  score_reason_json TEXT NOT NULL DEFAULT '[]',
  qualification_status TEXT NOT NULL DEFAULT 'unscored',
  qualification_reason TEXT,
  enrichment_json TEXT NOT NULL DEFAULT '{}',
  research_summary TEXT,
  -- Structured evidence array: { fact, sourceType, sourceUrl?, retrievedAt, confidence? }[]
  -- (ADR 0046 adjustment #6) -- the email-generation provider refuses to
  -- fill a placeholder with no matching entry here.
  personalization_facts_json TEXT NOT NULL DEFAULT '[]',
  campaign_id TEXT REFERENCES growth_campaigns(id),
  status TEXT NOT NULL DEFAULT 'discovered',
  owner TEXT,
  last_contacted_at TEXT,
  next_action_at TEXT,
  replied_at TEXT,
  converted_at TEXT,
  converted_business_id TEXT REFERENCES businesses(id),
  converted_creator_id TEXT REFERENCES creators(id),
  -- SHA-256 hash of the per-lead unsubscribe token (hashed-at-rest, same
  -- pattern as session tokens/share-link tokens) -- never the raw token.
  unsubscribe_token_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Creator vs. sales funnels stay distinct (ADR 0046 adjustment #9) -- a
  -- lead can be converted to AT MOST one kind of real entity, never both.
  CONSTRAINT chk_growth_leads_single_conversion_target
    CHECK (converted_business_id IS NULL OR converted_creator_id IS NULL)
);
CREATE UNIQUE INDEX idx_growth_leads_primary_normalized_email ON growth_leads(primary_normalized_email) WHERE primary_normalized_email IS NOT NULL;
CREATE UNIQUE INDEX idx_growth_leads_converted_business_id ON growth_leads(converted_business_id) WHERE converted_business_id IS NOT NULL;
CREATE UNIQUE INDEX idx_growth_leads_converted_creator_id ON growth_leads(converted_creator_id) WHERE converted_creator_id IS NOT NULL;
CREATE INDEX idx_growth_leads_domain ON growth_leads(domain);
CREATE INDEX idx_growth_leads_lead_type ON growth_leads(lead_type);
CREATE INDEX idx_growth_leads_status ON growth_leads(status);
CREATE INDEX idx_growth_leads_campaign_id ON growth_leads(campaign_id);
CREATE INDEX idx_growth_leads_next_action_at ON growth_leads(next_action_at);
CREATE INDEX idx_growth_leads_created_at ON growth_leads(created_at);

-- The real, only store of a lead's email addresses (ADR 0046 adjustment
-- #4 -- "do not assume one lead == one email address forever"). Phase 1's
-- sending logic only ever sends to the row with is_primary = true;
-- suppression checks are run against EVERY contact of a lead, never just
-- the primary, so adding a second unsuppressed address can never
-- accidentally make an otherwise-suppressed company sendable again.
CREATE TABLE growth_lead_contacts (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES growth_leads(id),
  email TEXT NOT NULL,
  normalized_email TEXT NOT NULL,
  label TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT,
  discovered_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_growth_lead_contacts_lead_id ON growth_lead_contacts(lead_id);
CREATE INDEX idx_growth_lead_contacts_normalized_email ON growth_lead_contacts(normalized_email);
-- At most one primary contact per lead.
CREATE UNIQUE INDEX idx_growth_lead_contacts_one_primary_per_lead ON growth_lead_contacts(lead_id) WHERE is_primary;

-- The append-only per-lead outbound history AND the email queue combined
-- -- a row's lifecycle (drafted -> queued -> claimed -> sending -> sent/
-- bounced/failed/canceled) IS the queue state. (lead_id, campaign_id,
-- touch_number) is the stable outbound-message identity (ADR 0046
-- adjustment #3): a retry reuses the SAME row rather than ever producing
-- a second one for the same logical message, even if a send_touch job is
-- wrongly claimed twice.
CREATE TABLE growth_touches (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES growth_leads(id),
  campaign_id TEXT NOT NULL REFERENCES growth_campaigns(id),
  sending_account_id TEXT,
  touch_number INTEGER NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  subject TEXT,
  body TEXT,
  -- Which personalization_facts_json entries (by index/fact text) backed
  -- this specific generated message -- traceability per ADR 0046
  -- adjustment #6.
  personalization_facts_used_json TEXT NOT NULL DEFAULT '[]',
  -- SHA-256 hash of this specific email's unsubscribe link token
  -- (hashed-at-rest, same pattern as session/share-link tokens). Stored
  -- per-touch, not per-lead, so every historically-sent email keeps a
  -- permanently valid unsubscribe link without ever needing to recover
  -- a raw token after the fact.
  unsubscribe_token_hash TEXT,
  status TEXT NOT NULL DEFAULT 'drafted',
  scheduled_for TEXT,
  claimed_by TEXT,
  claimed_at TEXT,
  sent_at TEXT,
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CONSTRAINT uq_growth_touches_lead_campaign_step UNIQUE (lead_id, campaign_id, touch_number)
);
CREATE INDEX idx_growth_touches_lead_id ON growth_touches(lead_id);
CREATE INDEX idx_growth_touches_campaign_id ON growth_touches(campaign_id);
CREATE INDEX idx_growth_touches_status ON growth_touches(status);
CREATE INDEX idx_growth_touches_scheduled_for ON growth_touches(scheduled_for);
CREATE UNIQUE INDEX idx_growth_touches_unsubscribe_token_hash ON growth_touches(unsubscribe_token_hash) WHERE unsubscribe_token_hash IS NOT NULL;
