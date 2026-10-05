/**
 * First-time dashboard tour (pre-launch UX pass). Pure configuration, no
 * React/DOM — deliberately testable without a browser environment (see
 * vitest.config.ts's `environment: "node"`).
 *
 * Each step's `target` is a CSS selector matching a `data-tour="..."`
 * attribute already present on the real dashboard element it describes —
 * never an invented control. `route` is the dashboard page that element
 * lives on; `DashboardTourOverlay` navigates there automatically between
 * steps rather than asking the user to find it themselves. `target: null`
 * means a centered card with no spotlight (used only for the final,
 * summary step).
 */

export type TourPlacement = "top" | "bottom" | "center";

export interface TourStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly route: string;
  readonly target: string | null;
  readonly placement: TourPlacement;
}

export const DASHBOARD_TOUR_STEPS: readonly TourStep[] = [
  {
    id: "quotes",
    title: "Your quotes land here",
    body:
      "Every customer estimate arrives on this dashboard. Open any quote to review the customer's photos, what Tallyvis's AI detected, and the price it calculated.",
    route: "/dashboard",
    target: '[data-tour="dashboard-recent-quotes"]',
    placement: "bottom",
  },
  {
    id: "ai-testing",
    title: "Test the AI before customers do",
    body:
      "This is Tallyvis's AI testing area — run real job photos through the exact same analysis your customers' estimator uses, before relying on it live.",
    route: "/dashboard/testing",
    target: '[data-tour="testing-intro"]',
    placement: "bottom",
  },
  {
    id: "upload-photos",
    title: "Upload photos from a known job",
    body: "Upload a few photos from a job you already know well, so you can see exactly what Tallyvis detects.",
    route: "/dashboard/testing",
    target: '[data-tour="testing-photos"]',
    placement: "bottom",
  },
  {
    id: "ground-truth",
    title: "Enter what's actually true",
    body:
      "Fill in the real window count, stories, and accessibility for that job. This is how you compare Tallyvis's AI observations against the real job.",
    route: "/dashboard/testing",
    target: '[data-tour="testing-ground-truth"]',
    placement: "top",
  },
  {
    id: "pricing",
    title: "Tallyvis analyzes. Your rules price it.",
    body: "Tallyvis identifies what the job involves. Your pricing rules — not the AI — determine the estimate.",
    route: "/dashboard/pricing",
    target: '[data-tour="pricing-explainer"]',
    placement: "bottom",
  },
  {
    id: "branding",
    title: "Make it look like your business",
    body: "Add your logo and brand color so the estimator matches your business once it's embedded on your website.",
    route: "/dashboard/settings",
    target: '[data-tour="settings-branding"]',
    placement: "top",
  },
  {
    id: "website",
    title: "Install it on your website",
    body:
      "Choose your platform — WordPress, GoDaddy, Shopify, custom HTML, or a plain iframe — and copy the snippet to start collecting real customer estimates.",
    route: "/dashboard/website",
    target: '[data-tour="website-platform-picker"]',
    placement: "top",
  },
  {
    id: "finish",
    title: "You're ready to go",
    body:
      "A customer visits your website, uploads photos and details, Tallyvis analyzes the job, and the estimate lands right back on this dashboard for you to review and follow up on.",
    route: "/dashboard",
    target: null,
    placement: "center",
  },
] as const;
