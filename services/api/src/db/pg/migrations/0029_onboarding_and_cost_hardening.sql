-- TallyVis V2 Phase 4 — self-service onboarding, AI cost-protection
-- hardening, and durable demo rate limiting (2026-12). Purely additive.

-- ---------------------------------------------------------------------
-- 1. Cross-process AI-request coordination. Phase 3's `ai_usage_events`
--    correctly prevented double-CHARGING a business for a concurrent or
--    retried identical request (via `UNIQUE(idempotency_key)`), but did
--    NOT prevent a second concurrent request from calling the real AI
--    provider a second time for the same logical request — an
--    in-process `Map` can coordinate two requests landing on the same
--    warm serverless instance, but has no way to know about a second
--    request landing on a DIFFERENT instance.
--
--    `completed_at` closes that gap: the leader request (the one that
--    actually won the `UNIQUE(idempotency_key)` insert) stamps this the
--    moment its real provider call settles — success or failure. A
--    second request that finds the idempotency key already present
--    checks this column: `NULL` means the leader (somewhere — same
--    process or a different one) is still actively working the request
--    right now, so the follower must NOT call the provider itself (see
--    `services/api/src/services/aiAnalysis.ts`'s `runAnalysisFor`) —
--    it fails safely with a "try again in a moment" message instead.
--    Already non-`NULL` means the leader has finished, so this is a
--    genuine SEQUENTIAL retry (the leader's attempt failed, or its
--    in-process result expired from cache) and is allowed to proceed
--    and call the provider again, exactly as Phase 3 already intended.
-- ---------------------------------------------------------------------
ALTER TABLE ai_usage_events ADD COLUMN completed_at TEXT;

-- ---------------------------------------------------------------------
-- 2. Durable anonymous-demo usage ledger. Phase 3's per-IP throttle for
--    the direct, un-embedded `/estimate` demo was an in-process `Map`
--    (`apps/app/src/lib/publicActions.ts`) — reset on every cold start
--    and blind to every OTHER concurrently-running instance, which is
--    not a real bound under distributed/serverless hosting (multiple
--    instances, or a visitor rotating IPs, each get their own fresh
--    allowance). `client_key` is a SHA-256 hash of the caller's IP,
--    never the raw address — this table's only job is "how many demo
--    analyses has this key triggered recently" and "how many has the
--    WHOLE anonymous pool triggered recently" (the real
--    unauthenticated-cost-exposure question), neither of which needs
--    the real IP on file. No foreign key, no PII beyond a one-way hash.
-- ---------------------------------------------------------------------
CREATE TABLE demo_ai_usage_events (
  id TEXT PRIMARY KEY,
  client_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_demo_ai_usage_events_client_key ON demo_ai_usage_events(client_key, created_at);
CREATE INDEX idx_demo_ai_usage_events_created_at ON demo_ai_usage_events(created_at);

-- ---------------------------------------------------------------------
-- 3. Self-service onboarding progress — one nullable timestamp per
--    stage, stamped the moment the OWNER explicitly confirms that stage
--    (never inferred from unrelated data, e.g. a pricing configuration
--    existing is not the same as the owner having reviewed it — every
--    business gets a seeded default pricing configuration at signup
--    regardless of whether anyone has looked at it yet). `NULL` across
--    all five is exactly "just signed up"; all five non-`NULL` is
--    "onboarding complete," read directly off these columns rather than
--    a separate derived/cached status, so there is exactly one source
--    of truth for the dashboard's "finish setup" checklist.
-- ---------------------------------------------------------------------
ALTER TABLE businesses ADD COLUMN onboarding_business_info_confirmed_at TEXT;
ALTER TABLE businesses ADD COLUMN onboarding_industry_selected_at TEXT;
ALTER TABLE businesses ADD COLUMN onboarding_pricing_confirmed_at TEXT;
ALTER TABLE businesses ADD COLUMN onboarding_estimator_confirmed_at TEXT;
ALTER TABLE businesses ADD COLUMN onboarding_published_at TEXT;

-- Optional business website, collected during the "business information"
-- onboarding stage — used both as a stored contact field and as the
-- input to the optional assisted-extraction feature (see
-- services/api/src/services/websiteExtraction.ts). Nullable; never
-- required.
ALTER TABLE businesses ADD COLUMN website_url TEXT;

-- ---------------------------------------------------------------------
-- 4. Installation-verification signals (see
--    docs/decisions/0050-onboarding-and-cost-hardening.md's "Hosted
--    estimator and embed installation verification" section for the
--    full reasoning on why `embed_last_seen_at` alone — touched by the
--    OWNER'S OWN dashboard actions too — was never a trustworthy signal
--    that a business's estimator is genuinely live on a real, external
--    website).
--
--    `embed_first_external_load_at`: stamped the first time the
--    `/embed/[embedId]` page detects it is running inside an iframe
--    (`window.self !== window.top`) — which only ever happens when
--    `public/embed.js` (or a hand-copied iframe snippet) has actually
--    mounted it on some OTHER page. The dashboard's own "Preview"
--    action deliberately opens this same URL in a new tab, never an
--    iframe, specifically so it can never set this column and be
--    mistaken for a real install.
--
--    `test_estimate_completed_at`: stamped when the business's own
--    "Run a test estimate" action completes a REAL analysis-and-pricing
--    round trip — never a fabricated success — without ever creating a
--    `customers`/`quotes` row (see `services/testEstimate.ts`'s own
--    comment for why a synthetic activity needs to stay synthetic).
-- ---------------------------------------------------------------------
ALTER TABLE businesses ADD COLUMN embed_first_external_load_at TEXT;
ALTER TABLE businesses ADD COLUMN test_estimate_completed_at TEXT;

-- ---------------------------------------------------------------------
-- 5. Lifecycle email idempotency. One row per (business, kind) — the
--    UNIQUE constraint IS the entire "never send the same lifecycle
--    email twice" guarantee (an `INSERT ... ON CONFLICT DO NOTHING`,
--    exactly the same shape `repositories/trialGrants.ts` already uses
--    for its own one-time-only guarantee), rather than a separate
--    "already sent" check-then-insert with its own race window. No
--    separate "canceled" state is persisted — a reminder that's become
--    irrelevant (e.g. onboarding finished before the 24-hour reminder
--    fires) is simply never sent in the first place, because the cron
--    job's own eligibility query re-checks the real current state
--    (`businesses.onboarding_published_at IS NULL`, etc.) immediately
--    before sending, not a stale snapshot from whenever it was
--    originally "scheduled."
-- ---------------------------------------------------------------------
CREATE TABLE lifecycle_email_sends (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  UNIQUE (business_id, kind)
);
