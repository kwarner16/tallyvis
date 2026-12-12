-- TallyVis V2 Phase 3 — subscription architecture, entitlements, and the
-- permanent no-card trial (2026-12). Purely additive: no existing column
-- changes meaning, no existing row's historical data is altered beyond
-- the one deliberate, documented backfill below.

-- ---------------------------------------------------------------------
-- 1. Close the "no subscription row = unrestricted access" loophole
--    WITHOUT silently revoking access from a business that shows real
--    signs of legitimate past use (see
--    services/api/src/services/entitlements.ts).
--
--    REVISED in TallyVis V2 Phase 4 (2026-12), before this migration was
--    ever applied to production (confirmed in the Phase 3 report — safe
--    to revise in place rather than layer a corrective migration on top
--    of one that was never live). Phase 3's original version of this
--    backfill set `legacy_access_grandfathered = TRUE` for EVERY
--    pre-existing row unconditionally. The Phase 4 brief flagged the
--    real problem with that: it would have granted permanent free
--    access to every historical test/abandoned/never-used account too,
--    not just genuine customers, and there is no way to tell those
--    apart from this migration alone.
--
--    The heuristic below only grandfathers a business that (a) has NO
--    subscription row at all — one that DOES is unaffected by this
--    column either way, see point 1b below — AND (b) shows at least one
--    concrete sign of real use: it was activated
--    (`businesses.activated_at`, set the first time a real customer
--    quote request comes in — see `services/activation.ts`), or it has
--    at least one real quote on file. A business with neither signal —
--    created an account and never used it — is NOT auto-grandfathered;
--    it resolves to `no_record` (no access) once this ships, exactly
--    like any new Phase-3-era signup that never started a trial would.
--
--    This is a HEURISTIC, not a guarantee of correctness, and is
--    explicitly NOT the end of the reconciliation process — see
--    `services/api/src/db/reconcileLegacyAccess.ts`, a READ-ONLY report
--    the owner should run against production before or immediately
--    after this migration ships, to review exactly which businesses
--    were auto-granted and which were left needing a manual decision,
--    and `grantLegacyAccess.ts` (unchanged from Phase 3) as the one
--    explicit, auditable way to correct any individual business
--    afterward in either direction.
-- ---------------------------------------------------------------------
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered_reason TEXT;
ALTER TABLE businesses ADD COLUMN legacy_access_grandfathered_at TEXT;

UPDATE businesses
SET legacy_access_grandfathered = TRUE,
    legacy_access_grandfathered_reason = 'Pre-existing business at Phase 4 migration time with no subscription row but a real activity signal (activated and/or has at least one quote) — auto-grandfathered by heuristic, not individually reviewed. See this migration''s own comment and reconcileLegacyAccess.ts.',
    legacy_access_grandfathered_at = NOW()::TEXT
WHERE legacy_access_grandfathered = FALSE
  AND id NOT IN (SELECT business_id FROM subscriptions)
  AND (
    activated_at IS NOT NULL
    OR id IN (SELECT business_id FROM quotes)
  );

-- ---------------------------------------------------------------------
-- 1b. Why a business WITH a subscription row needs no grandfathering,
--     and why `services/entitlements.ts`'s resolution order was changed
--     to make that true: Phase 3's original `resolveEntitlementState`
--     checked `legacyAccessGrandfathered` BEFORE even looking at
--     whether a subscription row existed, which meant a grandfathered
--     business with a REAL but canceled/past-due/incomplete
--     subscription would still resolve to the access-granting
--     `"grandfathered"` state — silently overriding a legitimate
--     cancellation or payment-failure restriction. Phase 4 moves the
--     grandfather check to apply ONLY when there is no subscription row
--     at all (the fallback for `"no_record"`), so a real subscription's
--     own status is always authoritative once one exists, and
--     grandfathering can never rescue a business from its own
--     cancellation or a failed payment.
-- ---------------------------------------------------------------------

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
