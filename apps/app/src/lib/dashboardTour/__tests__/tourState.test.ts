import { describe, expect, it } from "vitest";
import { DASHBOARD_TOUR_STEPS } from "../steps";
import {
  CLOSED_TOUR_STATE,
  TOUR_STEP_COUNT,
  closeTour,
  goBack,
  goNext,
  isFirstStep,
  isLastStep,
  progressLabel,
  shouldOfferWelcomePrompt,
  startTour,
} from "../tourState";

describe("DASHBOARD_TOUR_STEPS", () => {
  it("has between 6 and 8 steps, per the UX brief", () => {
    expect(DASHBOARD_TOUR_STEPS.length).toBeGreaterThanOrEqual(6);
    expect(DASHBOARD_TOUR_STEPS.length).toBeLessThanOrEqual(8);
  });

  it("every step has a non-empty route, title, and body", () => {
    for (const step of DASHBOARD_TOUR_STEPS) {
      expect(step.route.length).toBeGreaterThan(0);
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.body.length).toBeGreaterThan(0);
    }
  });

  it("every step id is unique", () => {
    const ids = DASHBOARD_TOUR_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only the final step has no target (a centered summary, not a spotlight)", () => {
    const withoutTarget = DASHBOARD_TOUR_STEPS.filter((s) => s.target === null);
    expect(withoutTarget).toHaveLength(1);
    expect(withoutTarget[0]?.id).toBe("finish");
  });
});

describe("startTour / closeTour", () => {
  it("startTour activates at step 0", () => {
    expect(startTour()).toEqual({ active: true, stepIndex: 0 });
  });

  it("closeTour returns the closed state", () => {
    expect(closeTour()).toEqual(CLOSED_TOUR_STATE);
    expect(closeTour().active).toBe(false);
  });
});

describe("goNext", () => {
  it("advances the step index while not on the last step", () => {
    const state = startTour();
    expect(goNext(state)).toEqual({ active: true, stepIndex: 1 });
  });

  it("closes the tour entirely when advancing past the last step", () => {
    const lastStep = { active: true, stepIndex: TOUR_STEP_COUNT - 1 };
    expect(goNext(lastStep).active).toBe(false);
  });

  it("is a no-op when the tour isn't active", () => {
    expect(goNext(CLOSED_TOUR_STATE)).toEqual(CLOSED_TOUR_STATE);
  });
});

describe("goBack", () => {
  it("decrements the step index", () => {
    const state = { active: true, stepIndex: 2 };
    expect(goBack(state)).toEqual({ active: true, stepIndex: 1 });
  });

  it("never goes below step 0", () => {
    const state = { active: true, stepIndex: 0 };
    expect(goBack(state)).toEqual({ active: true, stepIndex: 0 });
  });

  it("is a no-op when the tour isn't active", () => {
    expect(goBack(CLOSED_TOUR_STATE)).toEqual(CLOSED_TOUR_STATE);
  });
});

describe("isFirstStep / isLastStep", () => {
  it("reports the first and last step correctly", () => {
    expect(isFirstStep({ active: true, stepIndex: 0 })).toBe(true);
    expect(isFirstStep({ active: true, stepIndex: 1 })).toBe(false);
    expect(isLastStep({ active: true, stepIndex: TOUR_STEP_COUNT - 1 })).toBe(true);
    expect(isLastStep({ active: true, stepIndex: 0 })).toBe(false);
  });
});

describe("progressLabel", () => {
  it("formats as 1-indexed 'N of total'", () => {
    expect(progressLabel({ active: true, stepIndex: 0 })).toBe(`1 of ${TOUR_STEP_COUNT}`);
    expect(progressLabel({ active: true, stepIndex: TOUR_STEP_COUNT - 1 })).toBe(
      `${TOUR_STEP_COUNT} of ${TOUR_STEP_COUNT}`,
    );
  });
});

describe("shouldOfferWelcomePrompt", () => {
  it("is true only for 'not_started'", () => {
    expect(shouldOfferWelcomePrompt("not_started")).toBe(true);
    expect(shouldOfferWelcomePrompt("skipped")).toBe(false);
    expect(shouldOfferWelcomePrompt("completed")).toBe(false);
  });
});
