-- Autonomous Growth Engine, Phase 2 -- connecting real providers (see
-- docs/decisions/0045-growth-engine-phase-2-providers.md). Purely
-- additive extensions to the Phase 1 schema (ADR 0044) -- no existing
-- column changes type/meaning, nothing here changes the eligibility
-- gate or rollout-mode semantics.

-- Hunter Discover search criteria per campaign (sales leads only in
-- this phase). NULL means "no discovery configured for this campaign"
-- -- every existing campaign keeps working unchanged.
ALTER TABLE growth_campaigns ADD COLUMN discovery_query TEXT;
ALTER TABLE growth_campaigns ADD COLUMN discovery_location TEXT;

-- Gmail threading/reconciliation. provider_thread_id lets reply
-- detection find the right conversation; message_id_header is OUR OWN
-- deterministic RFC 2822 Message-ID (derived from the touch id before
-- send), used both for In-Reply-To/References chaining across touches
-- of the same lead+campaign and, if a crash ever leaves a touch stuck
-- in 'sending', as a reconciliation key to search Gmail for what
-- actually happened.
ALTER TABLE growth_touches ADD COLUMN provider_thread_id TEXT;
ALTER TABLE growth_touches ADD COLUMN message_id_header TEXT;
CREATE INDEX idx_growth_touches_provider_thread_id ON growth_touches(provider_thread_id) WHERE provider_thread_id IS NOT NULL;
CREATE UNIQUE INDEX idx_growth_touches_message_id_header ON growth_touches(message_id_header) WHERE message_id_header IS NOT NULL;

-- Real provenance for a detected reply (previously just lead_id).
-- provider_message_id is the idempotency key for ingestion -- polling
-- the same Gmail thread twice must never create a second
-- growth_replies row for the same message.
ALTER TABLE growth_replies ADD COLUMN campaign_id TEXT REFERENCES growth_campaigns(id);
ALTER TABLE growth_replies ADD COLUMN matched_touch_id TEXT REFERENCES growth_touches(id);
ALTER TABLE growth_replies ADD COLUMN sending_account_id TEXT REFERENCES growth_sending_accounts(id);
ALTER TABLE growth_replies ADD COLUMN provider_thread_id TEXT;
ALTER TABLE growth_replies ADD COLUMN provider_message_id TEXT;
CREATE UNIQUE INDEX idx_growth_replies_provider_message_id ON growth_replies(provider_message_id) WHERE provider_message_id IS NOT NULL;

-- One row per sending account that has completed the Gmail OAuth
-- connect flow (apps/app's /api/growth/gmail-oauth/{start,callback}).
-- The refresh token (and a short-lived access-token cache) are
-- encrypted at rest -- see growthProviders/credentialEncryption.ts --
-- because this credential can send real email as the connected inbox.
-- connected_google_email is the IDENTITY Gmail's own users.getProfile
-- returned at connect time, checked against growth_sending_accounts.email
-- every time it's used, so a sending account can never silently end up
-- authorized as the wrong inbox.
CREATE TABLE growth_sending_account_credentials (
  id TEXT PRIMARY KEY,
  sending_account_id TEXT NOT NULL REFERENCES growth_sending_accounts(id),
  provider TEXT NOT NULL DEFAULT 'gmail',
  encrypted_refresh_token TEXT NOT NULL,
  encrypted_access_token TEXT,
  access_token_expires_at TEXT,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  connected_google_email TEXT NOT NULL,
  connected_by_user_id TEXT REFERENCES users(id),
  connected_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_growth_sending_account_credentials_account ON growth_sending_account_credentials(sending_account_id);
