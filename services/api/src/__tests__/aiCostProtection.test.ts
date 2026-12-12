import { afterEach, describe, expect, it } from "vitest";
import { isAiEmergencyDisabled, AI_COST_LIMITS } from "../services/aiCostProtection";

/**
 * TallyVis V2 Phase 4 (2026-12) — pure, DB-free unit coverage of the
 * env-var-driven configuration half of `aiCostProtection.ts` (the
 * database-backed checks, `checkGlobalAiPoolCeiling`/
 * `checkAndRecordDemoAiUsage`, need a real Postgres connection and are
 * not exercised here — see the implementation report's verification
 * section).
 */

const ENV_KEYS = [
  "AI_EMERGENCY_DISABLE",
  "AI_DEMO_PER_CLIENT_LIMIT",
  "AI_DEMO_PER_CLIENT_WINDOW_MINUTES",
  "AI_DEMO_GLOBAL_DAILY_LIMIT",
  "AI_GLOBAL_DAILY_LIMIT_TRIAL",
  "AI_GLOBAL_DAILY_LIMIT_PAID",
] as const;

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

describe("isAiEmergencyDisabled", () => {
  it("is false by default", () => {
    expect(isAiEmergencyDisabled()).toBe(false);
  });

  it("is true for 'true' or '1', case-insensitively", () => {
    process.env.AI_EMERGENCY_DISABLE = "true";
    expect(isAiEmergencyDisabled()).toBe(true);
    process.env.AI_EMERGENCY_DISABLE = "TRUE";
    expect(isAiEmergencyDisabled()).toBe(true);
    process.env.AI_EMERGENCY_DISABLE = "1";
    expect(isAiEmergencyDisabled()).toBe(true);
  });

  it("is false for any other value, never a silent typo-triggered disable", () => {
    process.env.AI_EMERGENCY_DISABLE = "yes";
    expect(isAiEmergencyDisabled()).toBe(false);
  });
});

describe("AI_COST_LIMITS", () => {
  it("has conservative defaults when no env vars are set", () => {
    expect(AI_COST_LIMITS.demoPerClientLimit).toBe(6);
    expect(AI_COST_LIMITS.demoPerClientWindowMinutes).toBe(60);
    expect(AI_COST_LIMITS.demoGlobalDailyLimit).toBe(500);
    expect(AI_COST_LIMITS.trialPoolDailyLimit).toBe(2000);
    expect(AI_COST_LIMITS.paidPoolDailyLimit).toBe(5000);
  });

  it("reads a configured override", () => {
    process.env.AI_DEMO_GLOBAL_DAILY_LIMIT = "50";
    expect(AI_COST_LIMITS.demoGlobalDailyLimit).toBe(50);
  });

  it("falls back to the default for an unparseable value, never NaN/negative", () => {
    process.env.AI_GLOBAL_DAILY_LIMIT_PAID = "not-a-number";
    expect(AI_COST_LIMITS.paidPoolDailyLimit).toBe(5000);
    process.env.AI_GLOBAL_DAILY_LIMIT_PAID = "-10";
    expect(AI_COST_LIMITS.paidPoolDailyLimit).toBe(5000);
  });
});
