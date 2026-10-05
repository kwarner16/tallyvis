import { describe, expect, it } from "vitest";
import { DASHBOARD_TOUR_STEPS, isInfoStep, isNavigateStep } from "../steps";
import {
  CLOSED_TOUR_STATE,
  TOUR_STEP_COUNT,
  closeTour,
  goBack,
  goNext,
  handleRouteChange,
  isFirstStep,
  isLastStep,
  progressLabel,
  shouldOfferWelcomePrompt,
  startTour,
} from "../tourState";

describe("DASHBOARD_TOUR_STEPS", () => {
  it("has a reasonable number of steps", () => {
    expect(DASHBOARD_TOUR_STEPS.length).toBeGreaterThanOrEqual(8);
    expect(DASHBOARD_TOUR_STEPS.length).toBeLessThanOrEqual(12);
  });

  it("every step has a non-empty id, title, and body", () => {
    for (const step of DASHBOARD_TOUR_STEPS) {
      expect(step.id.length).toBeGreaterThan(0);
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.body.length).toBeGreaterThan(0);
    }
  });

  it("every step id is unique", () => {
    const ids = DASHBOARD_TOUR_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every step is either 'info' or 'navigate', never both/neither", () => {
    for (const step of DASHBOARD_TOUR_STEPS) {
      expect(isInfoStep(step) !== isNavigateStep(step)).toBe(true);
    }
  });

  it("an 'info' step never carries navigate-only fields, and vice versa — the two kinds are declaratively distinct, not one-off branches", () => {
    for (const step of DASHBOARD_TOUR_STEPS) {
      if (isNavigateStep(step)) {
        expect(step.navTarget.length).toBeGreaterThan(0);
        expect(step.expectedRoute.length).toBeGreaterThan(0);
        expect("route" in step).toBe(false);
        expect("target" in step).toBe(false);
      } else {
        expect(step.route.length).toBeGreaterThan(0);
        expect("navTarget" in step).toBe(false);
        expect("expectedRoute" in step).toBe(false);
      }
    }
  });

  it("only the final step has no target (a centered summary, not a spotlight)", () => {
    const infoSteps = DASHBOARD_TOUR_STEPS.filter(isInfoStep);
    const withoutTarget = infoSteps.filter((s) => s.target === null);
    expect(withoutTarget).toHaveLength(1);
    expect(withoutTarget[0]?.id).toBe("finish");
  });

  it("at least one step teaches real navigation (the whole point of this redesign)", () => {
    expect(DASHBOARD_TOUR_STEPS.some(isNavigateStep)).toBe(true);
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

  it("works identically regardless of whether the step being left/entered is 'info' or 'navigate' — Back is pure index math, not step-kind-aware", () => {
    const navigateStepIndex = DASHBOARD_TOUR_STEPS.findIndex(isNavigateStep);
    expect(navigateStepIndex).toBeGreaterThan(0);
    const onNavigateStep = { active: true, stepIndex: navigateStepIndex };
    expect(goBack(onNavigateStep)).toEqual({ active: true, stepIndex: navigateStepIndex - 1 });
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

describe("handleRouteChange", () => {
  const navigateStepIndex = DASHBOARD_TOUR_STEPS.findIndex(isNavigateStep);
  const navigateStep = DASHBOARD_TOUR_STEPS[navigateStepIndex];
  if (!navigateStep || !isNavigateStep(navigateStep)) throw new Error("fixture assumption broken");

  it("advances the tour when the pathname becomes the navigate step's expected route — however that happened (a real click, back/forward, a typed URL)", () => {
    const state = { active: true, stepIndex: navigateStepIndex };
    const next = handleRouteChange(state, navigateStep.expectedRoute);
    expect(next).toEqual({ active: true, stepIndex: navigateStepIndex + 1 });
  });

  it("does NOT advance when the pathname is anything other than the expected route — never incorrectly advances on an unrelated navigation", () => {
    const state = { active: true, stepIndex: navigateStepIndex };
    expect(handleRouteChange(state, "/dashboard/billing")).toEqual(state);
    expect(handleRouteChange(state, "/dashboard/settings")).toEqual(state);
  });

  it("never auto-navigates anything itself — it only reads a pathname that already changed and returns a new TourState, nothing else", () => {
    const state = { active: true, stepIndex: navigateStepIndex };
    const result = handleRouteChange(state, navigateStep.expectedRoute);
    // Pure data in, pure data out — no router, no side effect to observe
    // beyond the returned value.
    expect(typeof result).toBe("object");
    expect(result).not.toBe(state);
  });

  it("is a no-op while the current step is an 'info' step, even if the pathname matches that step's own route", () => {
    const infoStepIndex = DASHBOARD_TOUR_STEPS.findIndex(isInfoStep);
    const infoStep = DASHBOARD_TOUR_STEPS[infoStepIndex];
    if (!infoStep || !isInfoStep(infoStep)) throw new Error("fixture assumption broken");
    const state = { active: true, stepIndex: infoStepIndex };
    expect(handleRouteChange(state, infoStep.route)).toEqual(state);
  });

  it("is a no-op when the tour isn't active", () => {
    expect(handleRouteChange(CLOSED_TOUR_STATE, navigateStep.expectedRoute)).toEqual(CLOSED_TOUR_STATE);
  });

  it("re-advances correctly if the user backs into an already-satisfied navigate step (still on that same page)", () => {
    // Simulates Back landing on a navigate step whose destination the
    // user is still sitting on — handleRouteChange sees the same
    // already-true pathname and advances right past it again, rather
    // than getting stuck re-prompting a click that already happened.
    const backState = goBack({ active: true, stepIndex: navigateStepIndex + 1 });
    expect(backState.stepIndex).toBe(navigateStepIndex);
    expect(handleRouteChange(backState, navigateStep.expectedRoute).stepIndex).toBe(navigateStepIndex + 1);
  });
});
