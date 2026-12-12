import type { Queryable } from "../db/pg/client";
import { makeId } from "../db/ids";

/**
 * TallyVis V2 Phase 4 (2026-12) — "Global spending protection." The ONE
 * place every AI-provider-cost env var is read, so the full set a real
 * production deployment needs to configure is documented in exactly one
 * file (see the implementation report's "required production
 * configuration" section for the complete list with defaults).
 *
 * Deliberately conservative, configurable CEILINGS, not a real-dollar
 * budget — provider pricing was never verified against live credentials
 * in this environment (see docs/decisions/0014), so these are request
 * counts, not cost estimates. An operator who DOES know real pricing can
 * tighten or loosen every limit below via env vars without a code
 * change.
 *
 * These are a SEPARATE, OUTER layer of protection from the per-business
 * allowance in `services/entitlements.ts`/`repositories/aiUsage.ts` —
 * that layer bounds what any ONE business can consume; this layer bounds
 * what the WHOLE anonymous-demo/trial/paid pool can consume in
 * aggregate, in case a large number of individually-within-allowance
 * businesses (or a signup-abuse wave of brand-new trials) adds up to
 * more real spend than the business is prepared for on a given day.
 * "Background automation" (the Autonomous Growth Engine's own,
 * separately-configured AI usage for lead research) is explicitly out
 * of scope here — see CLAUDE.md's "do not modify unrelated growth
 * automation" boundary; it has its own independent
 * `GROWTH_RESEARCH_AI_*` provider configuration and does not share this
 * pool.
 */

function readIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Checked FIRST, before any other AI-related work — the cheapest
 * possible check (no database query at all) and the one an owner can
 * flip instantly in an emergency (a real incident, a runaway cost
 * spike, a suspected abuse pattern) without a deploy: set
 * `AI_EMERGENCY_DISABLE=true` in the hosting platform's environment
 * variables and redeploy/restart. Blocks EVERY AI analysis path — demo,
 * trial, and paid alike — deliberately all-or-nothing rather than
 * per-pool, since an emergency is exactly the situation where the
 * simplest possible lever matters more than precision.
 */
export function isAiEmergencyDisabled(): boolean {
  const raw = process.env.AI_EMERGENCY_DISABLE?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

export const AI_COST_LIMITS = {
  /** Anonymous demo: max analyses from one hashed client key within the window below. */
  get demoPerClientLimit(): number {
    return readIntEnv("AI_DEMO_PER_CLIENT_LIMIT", 6);
  },
  get demoPerClientWindowMinutes(): number {
    return readIntEnv("AI_DEMO_PER_CLIENT_WINDOW_MINUTES", 60);
  },
  /** Anonymous demo: max analyses across EVERY visitor combined, per rolling 24h — the real "IP rotation can't help an attacker" bound. */
  get demoGlobalDailyLimit(): number {
    return readIntEnv("AI_DEMO_GLOBAL_DAILY_LIMIT", 500);
  },
  /** Every trialing business combined, per rolling 24h — defense in depth against a signup-abuse wave, well above any plausible legitimate trial traffic (50/trial lifetime cap already bounds any ONE trial). */
  get trialPoolDailyLimit(): number {
    return readIntEnv("AI_GLOBAL_DAILY_LIMIT_TRIAL", 2000);
  },
  /** Every paid business combined, per rolling 24h — a conservative ceiling well above expected real usage at current customer counts; raise as the business actually grows. */
  get paidPoolDailyLimit(): number {
    return readIntEnv("AI_GLOBAL_DAILY_LIMIT_PAID", 5000);
  },
};

function windowStartIso(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60 * 1000).toISOString();
}

export interface GlobalCeilingResult {
  withinCeiling: boolean;
  /** Only set when `withinCeiling` is false — never fabricated in the "cannot be evaluated" case below. */
  reason?: "trial-pool-ceiling" | "paid-pool-ceiling";
}

/**
 * The per-business allowance in `entitlements.ts` already gates each
 * individual business; this additionally gates the TOTAL across every
 * business in the same pool (trial vs. paid, distinguished by whether
 * `ai_usage_events.billing_period_key` is the trial's literal `"trial"`
 * scope or a real `"YYYY-MM"` monthly scope). "Fail safely when cost
 * protection cannot be evaluated" (the brief's own words) means a
 * database error here throws — this function is called from inside the
 * SAME transaction/flow as the real charge, so a failure here aborts the
 * whole attempt rather than silently skipping the check and letting the
 * provider call through unprotected.
 */
export async function checkGlobalAiPoolCeiling(
  db: Queryable,
  pool: "trial" | "paid",
  now: Date = new Date(),
): Promise<GlobalCeilingResult> {
  const since = windowStartIso(now, 24 * 60);
  const limit = pool === "trial" ? AI_COST_LIMITS.trialPoolDailyLimit : AI_COST_LIMITS.paidPoolDailyLimit;
  const comparison = pool === "trial" ? "=" : "!=";
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ai_usage_events WHERE billing_period_key ${comparison} 'trial' AND created_at >= $1`,
    [since],
  );
  const count = Number(result.rows[0]?.count ?? "0");
  if (count >= limit) {
    return { withinCeiling: false, reason: pool === "trial" ? "trial-pool-ceiling" : "paid-pool-ceiling" };
  }
  return { withinCeiling: true };
}

export interface DemoUsageResult {
  allowed: boolean;
  reason?: "per-client-limit" | "global-limit";
}

/**
 * Durable, cross-process anonymous-demo throttle — replaces (does not
 * merely supplement) the single-process per-IP `Map` in
 * `apps/app/src/lib/publicActions.ts`, which could not see requests
 * landing on a different serverless instance or surviving IP rotation
 * across many distinct visitors. `clientKey` must already be a one-way
 * hash of the caller's IP (never the raw address — see migration 0029's
 * own comment on `demo_ai_usage_events`). No advisory lock: this is a
 * soft, approximate rate limit (a handful of requests slipping through
 * a true dead-heat race is an acceptable cost, unlike the per-business
 * allowance's exact-once charging guarantee, which genuinely needs one)
 * — and the real dollar-cost exposure this protects against is already
 * near-zero regardless, since the demo path runs the deterministic mock
 * analyzer, never a real paid provider call (see
 * `services/aiAnalysis.ts`'s `runAnalysisFor`).
 */
export async function checkAndRecordDemoAiUsage(
  db: Queryable,
  clientKey: string,
  now: Date = new Date(),
): Promise<DemoUsageResult> {
  const perClientSince = windowStartIso(now, AI_COST_LIMITS.demoPerClientWindowMinutes);
  const perClientResult = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM demo_ai_usage_events WHERE client_key = $1 AND created_at >= $2`,
    [clientKey, perClientSince],
  );
  if (Number(perClientResult.rows[0]?.count ?? "0") >= AI_COST_LIMITS.demoPerClientLimit) {
    return { allowed: false, reason: "per-client-limit" };
  }

  const globalSince = windowStartIso(now, 24 * 60);
  const globalResult = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM demo_ai_usage_events WHERE created_at >= $1`,
    [globalSince],
  );
  if (Number(globalResult.rows[0]?.count ?? "0") >= AI_COST_LIMITS.demoGlobalDailyLimit) {
    return { allowed: false, reason: "global-limit" };
  }

  await db.query(`INSERT INTO demo_ai_usage_events (id, client_key, created_at) VALUES ($1, $2, $3)`, [
    makeId("demo_ai_usage"),
    clientKey,
    now.toISOString(),
  ]);
  return { allowed: true };
}
