import type { DashboardTourStatus } from "@tallyvis/api";
import { DASHBOARD_TOUR_STEPS, isNavigateStep } from "./steps";

/**
 * Pure state transitions for the first-time dashboard tour — no
 * React/DOM, so these are tested directly (see `__tests__/tourState.test.ts`)
 * without needing a browser environment.
 */

export const TOUR_STEP_COUNT = DASHBOARD_TOUR_STEPS.length;

export interface TourState {
  readonly active: boolean;
  readonly stepIndex: number;
}

export const CLOSED_TOUR_STATE: TourState = { active: false, stepIndex: 0 };

export function startTour(): TourState {
  return { active: true, stepIndex: 0 };
}

export function closeTour(): TourState {
  return CLOSED_TOUR_STATE;
}

/** Advances one step, or closes the tour entirely from its last step — "Finish" and "Next" are the same action on that step. */
export function goNext(state: TourState): TourState {
  if (!state.active) return state;
  const nextIndex = state.stepIndex + 1;
  return nextIndex >= TOUR_STEP_COUNT ? closeTour() : { active: true, stepIndex: nextIndex };
}

/** Never goes below the first step — there is no "back" out of the tour itself, only "Skip tour"/close. */
export function goBack(state: TourState): TourState {
  if (!state.active) return state;
  return { active: true, stepIndex: Math.max(0, state.stepIndex - 1) };
}

export function isFirstStep(state: TourState): boolean {
  return state.stepIndex === 0;
}

export function isLastStep(state: TourState): boolean {
  return state.stepIndex === TOUR_STEP_COUNT - 1;
}

/** e.g. "3 of 8" — 1-indexed for display. */
export function progressLabel(state: TourState): string {
  return `${Math.min(state.stepIndex, TOUR_STEP_COUNT - 1) + 1} of ${TOUR_STEP_COUNT}`;
}

/**
 * The ONLY place a "navigate" step ever advances — deliberately pure and
 * decoupled from any router/DOM so the actual rule ("did the real
 * pathname become the expected one") is unit-testable on its own,
 * independent of how that pathname change happened (a real click on the
 * highlighted nav item, browser back/forward, a typed URL, or the user
 * already having arrived some other way before this step even became
 * active). An "info" step, or any pathname that doesn't match, is always
 * a no-op — this function never navigates anything itself, only reacts
 * to navigation that already happened.
 */
export function handleRouteChange(state: TourState, pathname: string): TourState {
  if (!state.active) return state;
  const step = DASHBOARD_TOUR_STEPS[state.stepIndex];
  if (!step || !isNavigateStep(step)) return state;
  if (pathname !== step.expectedRoute) return state;
  return goNext(state);
}

/**
 * The automatic welcome prompt is offered exactly once, ever, per user —
 * only while the persisted status is still `"not_started"`. Both
 * `"skipped"` and `"completed"` are terminal: restarting later (Settings'
 * "Take dashboard tour") goes straight into the step sequence instead,
 * via `startTour()`, and never re-shows this prompt.
 */
export function shouldOfferWelcomePrompt(status: DashboardTourStatus): boolean {
  return status === "not_started";
}
