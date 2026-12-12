import { describe, expect, it } from "vitest";
import { TRIAL_DAYS, TRIAL_MAX_AI_ESTIMATES, TRIAL_MAX_INDUSTRIES, getTrialDaysForNewSubscription } from "../trial";

describe("getTrialDaysForNewSubscription", () => {
  it("is a flat, permanent 30 days — no calendar-based promotion window", () => {
    expect(getTrialDaysForNewSubscription(new Date("2026-01-01T00:00:00.000Z"))).toBe(30);
    expect(getTrialDaysForNewSubscription(new Date("2027-01-01T00:00:00.000Z"))).toBe(30);
    expect(getTrialDaysForNewSubscription(new Date("2099-01-01T00:00:00.000Z"))).toBe(30);
  });

  it("defaults to the current time when no date is given, and is still 30", () => {
    expect(getTrialDaysForNewSubscription()).toBe(30);
  });
});

describe("TRIAL_DAYS", () => {
  it("is the one authoritative constant, 30", () => {
    expect(TRIAL_DAYS).toBe(30);
  });
});

describe("trial usage bounds", () => {
  it("defines a bounded AI-estimate allowance for the entire trial", () => {
    expect(TRIAL_MAX_AI_ESTIMATES).toBe(50);
  });

  it("defines a bounded industry allowance for the trial", () => {
    expect(TRIAL_MAX_INDUSTRIES).toBe(1);
  });
});
