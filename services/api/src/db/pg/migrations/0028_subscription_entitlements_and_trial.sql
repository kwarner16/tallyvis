-- TallyVis V2 Phase 3 — subscription architecture, entitlements, and the
-- permanent no-card trial (2026-12). Purely additive: no existing column
-- changes meaning, no existing row's historical data is altered beyond
-- the one deliberate, documented backfill below.

-- ---------------------------------------------------------------------
-- 1. Close the "no subscription row = unrestricted access" loophole
--    WITHOUT silently revoking access from any business that already
--    had it (see services/api/src/services/entitlements.ts).
--
--    The backfill below IS the reconciliation, not a guess: every
--    business that exists at the moment this migration runs already
--    worked correctly under the OLD rule ("no subscription row at all
--    is legacy/pre-billing access, not a lockout" — see
--    docs/decisions/0016). Setting TRUE for exactly those rows, and
--    leaving the column's own DEFAULT FALSE for every row created
--    AFTER this point, means: every pre-existing legitimate customer
--    keeps working exactly as before (nothing to manually review), and
--    every NEW business from this point on must earn access through a
--    real trial or subscription — which Phase 3's new automatic-trial-
--    at-signup now always grants anyway, so this is not expected to
--    visibly affect any real new signup either. See
--    packages/types/src/index.ts's `Business.legacyAccessGrandfathered`
--    for the full reasoning and `services/api/src/db/grantLegacyAccess.ts`
--    for the only other way this can ever be set, afterward.
-- ---------------------------------------------------------------------
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered_reason TEXT;
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered_at TEXT;

UPDATE businesses
SET legacy_access_grandfathered = TRUE,
    legacy_access_grandfathered_reason = 'Pre-existing business at Phase 3 migration time — grandfathered automatically, not individually reviewed (see this migration''s own comment).',
    legacy_access_grandfathered_at = NOW()::TEXT
WHERE legacy_access_grandfathered = FALSE;

-- ---------------------------------------------------------------------
-- 2. MRR/reporting correctness once two different prices can exist for
--    the "same" plan_id (the Phase 3 price change — see
--    packages/config/src/plans.ts's header comment) and once annual
--    billing exists at all (an annual Stripe Price's unit_amount is NOT
--    directly comparable to a monthly one). `services/admin.ts`'s
--    `calculateMrrBreakdown` previously derived price from
--    `getPlan(planId).monthlyPriceCents` alone, correct only because no
--    per-business custom pricing or price change had ever existed.
--    These two columns capture the REAL current price Stripe reports
--    for a subscription (via `buildSubscriptionPatchFromStripe`),
--    letting MRR calculation prefer the real, as-billed figure and
--    fall back to the config-derived estimate only when not yet known
--    (e.g. a trial-only row with no real Stripe subscription at all).
--    NULL for every pre-existing row — never fabricated/backfilled, the
--    same "absence is honest, not guessed" rule every other nullable
--    Stripe-sourced column on this table already follows.
-- ---------------------------------------------------------------------
ALTER TABLE subscriptions ADD COLUMN current_price_cents INTEGER;
ALTER TABLE subscriptions ADD COLUMN billing_interval TEXT;

-- ---------------------------------------------------------------------
-- 3. AI usage metering — tenant-isolated, append-only ledger. One row
--    per CHARGED analysis attempt (never per raw HTTP request — a
--    request that fails input validation before ever reaching the AI
--    provider is not charged; see services/api/src/services/aiAnalysis.ts).
--
--    `idempotency_key` is UNIQUE: the same logical request (same
--    business, same photos, same property details — see
--    aiAnalysis.ts's existing `dedupKey`) can never be charged twice,
--    even under a client retry or a near-simultaneous duplicate
--    submission. `billing_period_key` (a plain 'YYYY-MM' UTC string,
--    computed at insert time, never recomputed later) is what a
--    monthly-plan allowance check counts against; the trial's own
--    allowance instead counts every row for that business regardless
--    of period (a one-time, not monthly, ceiling — see
--    packages/config/src/trial.ts).
--
--    Atomicity under concurrent requests is NOT enforced by a
--    constraint on this table alone (a plain COUNT(*)-then-INSERT has
--    a race window) — `services/api/src/repositories/aiUsage.ts`'s
--    `recordAiUsageIfAllowed` wraps the count-check-and-insert in a
--    transaction holding a `pg_advisory_xact_lock` keyed on
--    (business_id, billing_period_key), the same advisory-lock pattern
--    `db/pg/migrate.ts` already uses for its own concurrent-safety
--    requirement — chosen for consistency with an established pattern
--    in this codebase, not invented fresh.
-- ---------------------------------------------------------------------
CREATE TABLE ai_usage_events (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  billing_period_key TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ai_usage_events_business_period ON ai_usage_events(business_id, billing_period_key);

-- ---------------------------------------------------------------------
-- 4. Trial-abuse ledger, keyed by normalized email — DELIBERATELY NOT
--    touched by `repositories/accountDeletion.ts`'s `deleteAllBusinessData`
--    (confirmed by reading that function directly: it DELETES the
--    `subscriptions` row, which is where the existing `trial_used_at`
--    marker lives — meaning, before this table existed, deleting an
--    account and signing up again with the SAME email was a complete
--    trial-reset loophole, found by tracing the code, not assumed).
--    `business_id` here is intentionally a PLAIN TEXT column, NOT a
--    foreign key — it must survive the referenced business row being
--    deleted later, which a REFERENCES constraint (even ON DELETE SET
--    NULL) would complicate for no benefit; this table's only job is
--    "has this email ever been granted a trial," which remains true
--    forever regardless of what happens to the business that first
--    claimed it.
-- ---------------------------------------------------------------------
CREATE TABLE trial_grants (
  id TEXT PRIMARY KEY,
  normalized_email TEXT NOT NULL UNIQUE,
  business_id TEXT NOT NULL,
  granted_at TEXT NOT NULL
);
