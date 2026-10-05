/**
 * First-time dashboard tour (pre-launch UX pass, revised to teach real
 * navigation — see DashboardTourOverlay.tsx). Pure configuration, no
 * React/DOM — deliberately testable without a browser environment (see
 * vitest.config.ts's `environment: "node"`).
 *
 * Two kinds of step:
 *   - `"info"` — explains something already on screen. Carries `route`
 *     (DashboardTourOverlay auto-navigates here if not already there) and
 *     `target`, a CSS selector matching a `data-tour="..."` attribute on
 *     the real element being explained (`null` only for the centered,
 *     no-spotlight "finish" step).
 *   - `"navigate"` — teaches WHERE a feature lives. Carries `navTarget`
 *     (a CSS selector matching a `data-tour-nav="..."` attribute on the
 *     REAL sidebar/mobile-nav link) and `expectedRoute`. The overlay never
 *     auto-navigates for this kind — it highlights the real nav item and
 *     waits for the pathname to actually become `expectedRoute`, however
 *     that happens (a real click, browser back/forward, a typed URL).
 *
 * Every selector matches an attribute already present on the real
 * dashboard element it describes — never an invented control.
 */

export type TourPlacement = "top" | "bottom" | "center";

interface BaseTourStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

export interface InfoTourStep extends BaseTourStep {
  readonly kind: "info";
  readonly route: string;
  readonly target: string | null;
  readonly placement: TourPlacement;
}

export interface NavigateTourStep extends BaseTourStep {
  readonly kind: "navigate";
  readonly navTarget: string;
  readonly expectedRoute: string;
}

export type TourStep = InfoTourStep | NavigateTourStep;

export function isInfoStep(step: TourStep): step is InfoTourStep {
  return step.kind === "info";
}

export function isNavigateStep(step: TourStep): step is NavigateTourStep {
  return step.kind === "navigate";
}

export const DASHBOARD_TOUR_STEPS: readonly TourStep[] = [
  {
    kind: "info",
    id: "quotes",
    title: "Your quotes land here",
    body:
      "Every customer estimate arrives on this dashboard. Open any quote to review the customer's photos, what Tallyvis's AI detected, and the price it calculated.",
    route: "/dashboard",
    target: '[data-tour="dashboard-recent-quotes"]',
    placement: "bottom",
  },
  {
    kind: "navigate",
    id: "find-testing",
    title: "Find AI Estimate Testing",
    body: "Click “AI Testing” in the menu to see how you can test Tallyvis before customers use it.",
    navTarget: '[data-tour-nav="testing"]',
    expectedRoute: "/dashboard/testing",
  },
  {
    kind: "info",
    id: "testing-photos",
    title: "Upload photos from a known job",
    body: "Upload a few photos from a job you already know well, so you can see exactly what Tallyvis detects.",
    route: "/dashboard/testing",
    target: '[data-tour="testing-photos"]',
    placement: "bottom",
  },
  {
    kind: "info",
    id: "testing-ground-truth",
    title: "Enter what's actually true",
    body:
      "Fill in the real window count, stories, and accessibility for that job. This is how you compare Tallyvis's AI observations against the real job.",
    route: "/dashboard/testing",
    target: '[data-tour="testing-ground-truth"]',
    placement: "top",
  },
  {
    kind: "navigate",
    id: "find-pricing",
    title: "Now let's set up your pricing",
    body: "Click “Pricing” in the menu.",
    navTarget: '[data-tour-nav="pricing"]',
    expectedRoute: "/dashboard/pricing",
  },
  {
    kind: "info",
    id: "pricing",
    title: "Tallyvis analyzes. Your rules price it.",
    body: "Tallyvis identifies what the job involves. Your pricing rules — not the AI — determine the estimate.",
    route: "/dashboard/pricing",
    target: '[data-tour="pricing-explainer"]',
    placement: "bottom",
  },
  {
    kind: "navigate",
    id: "find-settings",
    title: "Find your branding settings",
    body: "Click “Settings” in the menu.",
    navTarget: '[data-tour-nav="settings"]',
    expectedRoute: "/dashboard/settings",
  },
  {
    kind: "info",
    id: "branding",
    title: "Make it look like your business",
    body: "Add your logo and brand color so the estimator matches your business once it's embedded on your website.",
    route: "/dashboard/settings",
    target: '[data-tour="settings-branding"]',
    placement: "top",
  },
  {
    kind: "navigate",
    id: "find-website",
    title: "Find the website install page",
    body: "Click “Website” in the menu.",
    navTarget: '[data-tour-nav="website"]',
    expectedRoute: "/dashboard/website",
  },
  {
    kind: "info",
    id: "website",
    title: "Install it on your website",
    body:
      "Choose your platform — WordPress, GoDaddy, Shopify, custom HTML, or a plain iframe — and copy the snippet to start collecting real customer estimates.",
    route: "/dashboard/website",
    target: '[data-tour="website-platform-picker"]',
    placement: "top",
  },
  {
    kind: "info",
    id: "finish",
    title: "You're ready to go",
    body:
      "A customer visits your website, uploads photos and details, Tallyvis analyzes the job, and the estimate lands right back on this dashboard for you to review and follow up on.",
    route: "/dashboard",
    target: null,
    placement: "center",
  },
] as const;
