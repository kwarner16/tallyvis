-- Autonomous Growth Engine, Phase 1 -- part 2/3 (see
-- docs/decisions/0046-autonomous-growth-engine.md). Sending accounts,
-- deliverability checklist records, the email-verification cache, and
-- the durable growth_jobs work queue every Vercel Cron route reads from
-- (ADR 0046 adjustment #1) rather than scanning/mutating business rows
-- directly from a cron route. Purely additive.

-- Deliberately a completely separate table/identity from any
-- transactional-email concept -- Growth Engine outbound must never fall
-- back to or share reputation with services/api/src/notifications/'s
-- EmailProvider (ADR 0046 adjustment #7).
CREATE TABLE growth_sending_accounts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  purpose TEXT,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  outbound_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  daily_limit INTEGER NOT NULL DEFAULT 10,
  sends_today INTEGER NOT NULL DEFAULT 0,
  sends_today_date TEXT,
  reputation_status TEXT NOT NULL DEFAULT 'unknown',
  authentication_status TEXT NOT NULL DEFAULT 'unknown',
  last_sent_at TEXT,
  cooldown_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_growth_sending_accounts_email ON growth_sending_accounts(email);

-- One row per sending domain/account -- admin-recorded or eventually
-- verified, never auto-claimed true (spec section 9: "Do not claim DNS/
-- authentication is configured unless it has actually been verified.").
CREATE TABLE growth_deliverability_checks (
  id TEXT PRIMARY KEY,
  sending_account_id TEXT NOT NULL REFERENCES growth_sending_accounts(id),
  spf_status TEXT NOT NULL DEFAULT 'unknown',
  dkim_status TEXT NOT NULL DEFAULT 'unknown',
  dmarc_status TEXT NOT NULL DEFAULT 'unknown',
  from_domain_aligned BOOLEAN NOT NULL DEFAULT FALSE,
  bounce_rate REAL,
  complaint_rate REAL,
  unsubscribe_rate REAL,
  delivery_rate REAL,
  notes TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL,
  checked_by_user_id TEXT REFERENCES users(id)
);
CREATE INDEX idx_growth_deliverability_checks_sending_account_id ON growth_deliverability_checks(sending_account_id);

-- Cache so the same address is never re-verified needlessly (spec section 5).
CREATE TABLE growth_email_verifications (
  id TEXT PRIMARY KEY,
  normalized_email TEXT NOT NULL,
  result TEXT NOT NULL,
  provider TEXT NOT NULL,
  checked_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_growth_email_verifications_normalized_email ON growth_email_verifications(normalized_email);

-- The durable job queue (ADR 0046 adjustment #1). Every scheduled
-- pipeline stage (qualify_lead, verify_email, build_campaign_queue,
-- send_touch, schedule_followup, poll_replies) is a row here; Vercel
-- Cron routes only ever claim-and-process a bounded batch through
-- growthJobs.ts, never scan/act on business rows directly.
--
-- Claiming uses `FOR UPDATE SKIP LOCKED` (see growthJobs.ts's
-- claimGrowthJobs) so two concurrent cron invocations can never claim
-- the same row, and lock_expires_at is a reclaimable lease so a crashed/
-- timed-out run's claim doesn't permanently stall that job.
CREATE TABLE growth_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  claimed_by TEXT,
  claimed_at TEXT,
  lock_expires_at TEXT,
  scheduled_for TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_growth_jobs_claim_lookup ON growth_jobs(job_type, status, scheduled_for);
CREATE INDEX idx_growth_jobs_target ON growth_jobs(target_type, target_id);
