/**
 * TallyVis V2 Phase 3 (subscription architecture, 2026-12) — the single
 * authoritative commercial configuration: plan identifiers, monthly AND
 * annual prices, Stripe price mappings, and feature entitlements. Shared
 * by apps/web's marketing pricing section, apps/app's onboarding/billing
 * screens, and `services/api`'s entitlement/billing code, so none of the
 * three can ever drift apart (see
 * docs/decisions/0016-onboarding-billing-embed.md's original "do not
 * duplicate plan definitions" rule, now extended to entitlements too).
 *
 * PRICE CHANGE FROM PHASE 1/2's $69/$159/$299: this is a genuine new
 * commercial structure (Starter $29/$290, Growth $59/$590, Pro
 * $99/$990 — annual = 10x monthly, i.e. 2 months free), not a
 * styling-only update. Plan IDENTIFIERS ("starter"/"growth"/"pro") are
 * UNCHANGED/stable — only their prices and entitlements moved — so no
 * existing `subscriptions.plan_id` value needs migrating. `Plan` gains
 * `annualPriceCents` and a SEPARATE `stripeAnnualPriceEnvVar` — a NEW,
 * DIFFERENT set of env var names from the original
 * `STRIPE_PRICE_STARTER`/`_GROWTH`/`_PRO` (now implicitly the "legacy
 * monthly" names), per the explicit instruction not to silently repoint
 * an existing env var at a different real-world price. A business
 * already subscribed at the old $69/$159/$299 keeps paying exactly that
 * — Stripe subscriptions do not silently re-price when a Price id's
 * *application code* reference changes; only a NEW Checkout session
 * (this app's own `createCheckoutSessionForPlan`) or an explicit Stripe
 * Customer Portal plan change ever picks up a different Price. See
 * docs/decisions/0049-subscription-architecture-v2.md for the full
 * reasoning.
 */

export type PlanId = "starter" | "growth" | "pro";
export type BillingInterval = "month" | "year";

/**
 * The TARGET feature entitlements for each plan (brief section 5).
 * `aiEstimatesPerMonth`/`maxIndustries`/`maxTeamMembers` are real numeric
 * limits the entitlement system in `services/api` enforces today.
 * `removesTallyvisBranding` is also enforced today (see
 * `apps/app/src/components/StepShell.tsx`'s `PoweredByTallyvis`). Every
 * OTHER boolean below describes a capability that does **not yet exist**
 * as working, enforceable product functionality — no industry-selection
 * UI, no team-invite flow, no conditional-question builder, no follow-up
 * automation for customer quotes (the existing "follow-up" system is the
 * OWNER's own outbound lead-gen tool, a completely different feature),
 * no appointment-reminder trigger, no revenue-opportunity tracking, no
 * reporting beyond the existing dashboard metric cards. They are defined
 * here so the entitlement DATA MODEL is ready for when each capability
 * is actually built, and so this config is the one place a future phase
 * wires a real check into — never surfaced as an operational feature
 * anywhere in the UI today. See the implementation report's full
 * feature-by-feature audit (classified implemented / incomplete / not
 * implemented / external-dependent / planned) for exactly what's real.
 */
export interface PlanEntitlements {
  /** Hard monthly ceiling on AI-assisted property analyses — enforced server-side, see services/api/src/services/entitlements.ts. */
  aiEstimatesPerMonth: number;
  maxIndustries: number;
  maxTeamMembers: number;
  /** Enforced today — see StepShell.tsx's PoweredByTallyvis. */
  removesTallyvisBranding: boolean;
  /** NOT implemented — no "advanced" customization surface exists beyond the existing basic logo/color controls. */
  advancedEstimatorCustomization: boolean;
  /** NOT implemented — no customer-quote follow-up automation exists (do not confuse with the unrelated internal Growth Engine). */
  automatedQuoteFollowUps: boolean;
  /** Gated, but the underlying SMS feature is ALSO gated behind SMS_A2P_APPROVED/Twilio config regardless of plan — "where available" in the brief's own wording. */
  customerSms: boolean;
  /** NOT implemented — sendAppointmentReminderSms exists as a function with no wired trigger (no scheduling data model). */
  appointmentReminders: boolean;
  /** NOT implemented beyond the existing basic dashboard metric cards (every plan already gets those). */
  conversionAnalytics: boolean;
  /** NOT implemented — no such feature exists in any form. */
  revenueOpportunityTracking: boolean;
  /** NOT implemented — estimator questions are fixed per industry-config, not business-configurable conditional logic. */
  advancedConditionalQuestions: boolean;
  /** NOT implemented beyond basic dashboard metrics. */
  advancedReporting: boolean;
  /** Not a code feature — an internal support-process policy, not something to enforce in software. */
  priorityIssueResolution: boolean;
}

export interface Plan {
  id: PlanId;
  name: string;
  monthlyPriceCents: number;
  /** Always exactly 10x monthlyPriceCents (2 months free) — see getAnnualSavingsCents/MONTHS_FREE_ANNUALLY below, never hand-duplicated per plan. */
  annualPriceCents: number;
  description: string;
  /**
   * Marketing-facing bullet copy — DELIBERATELY SHORTER than the full
   * target `entitlements` shape above. Only lists capabilities actually
   * implemented and verified today (CLAUDE.md's "do not present a stub
   * or mock as production-ready" rule, applied to marketing copy): the
   * AI-estimate allowance, the real industry/branding-removal gates, and
   * every genuinely-shipped capability from the Phase 2/2.1 feature set.
   * Never a feature from `entitlements` whose boolean is merely "planned."
   */
  features: string[];
  /** Highlighted as the recommended choice in plan-selection UI — cosmetic only, not a functional difference. Growth is the brief's "primary recommended plan." */
  featured?: boolean;
  /** Name of the env var holding this plan's real Stripe MONTHLY recurring Price id for the running environment. */
  stripePriceEnvVar: string;
  /** Name of the env var holding this plan's real Stripe ANNUAL recurring Price id — a SEPARATE, newly-introduced env var, never the monthly one repurposed. */
  stripeAnnualPriceEnvVar: string;
  entitlements: PlanEntitlements;
}

/** Annual pricing is always exactly 10 months' worth of the monthly price — "two months of equivalent savings," the brief's own phrase, computed once here so it can never drift per-plan. */
const MONTHS_BILLED_ANNUALLY = 10;

function annualPriceFor(monthlyPriceCents: number): number {
  return monthlyPriceCents * MONTHS_BILLED_ANNUALLY;
}

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    monthlyPriceCents: 2900,
    annualPriceCents: annualPriceFor(2900),
    description: "For a single crew getting started with window-cleaning estimating.",
    features: [
      "50 AI-assisted estimates / month",
      "Website estimator & hosted link",
      "Business-defined pricing rules",
      "Customer & quote management",
      "Digital quote acceptance",
      "Email notifications",
    ],
    stripePriceEnvVar: "STRIPE_PRICE_STARTER_MONTHLY",
    stripeAnnualPriceEnvVar: "STRIPE_PRICE_STARTER_ANNUAL",
    entitlements: {
      aiEstimatesPerMonth: 50,
      maxIndustries: 1,
      maxTeamMembers: 1,
      removesTallyvisBranding: false,
      advancedEstimatorCustomization: false,
      automatedQuoteFollowUps: false,
      customerSms: false,
      appointmentReminders: false,
      conversionAnalytics: false,
      revenueOpportunityTracking: false,
      advancedConditionalQuestions: false,
      advancedReporting: false,
      priorityIssueResolution: false,
    },
  },
  {
    id: "growth",
    name: "Growth",
    monthlyPriceCents: 5900,
    annualPriceCents: annualPriceFor(5900),
    description: "For businesses ready to put quoting on their own website.",
    features: [
      "150 AI-assisted estimates / month",
      "Everything in Starter",
      "Remove TallyVis branding",
      "Customer SMS, where configured",
    ],
    featured: true,
    stripePriceEnvVar: "STRIPE_PRICE_GROWTH_MONTHLY",
    stripeAnnualPriceEnvVar: "STRIPE_PRICE_GROWTH_ANNUAL",
    entitlements: {
      aiEstimatesPerMonth: 150,
      maxIndustries: 3,
      maxTeamMembers: 3,
      removesTallyvisBranding: true,
      advancedEstimatorCustomization: false,
      automatedQuoteFollowUps: false,
      customerSms: true,
      appointmentReminders: false,
      conversionAnalytics: false,
      revenueOpportunityTracking: false,
      advancedConditionalQuestions: false,
      advancedReporting: false,
      priorityIssueResolution: false,
    },
  },
  {
    id: "pro",
    name: "Pro",
    monthlyPriceCents: 9900,
    annualPriceCents: annualPriceFor(9900),
    description: "For multi-crew operations that need more visibility.",
    features: ["300 AI-assisted estimates / month", "Everything in Growth"],
    stripePriceEnvVar: "STRIPE_PRICE_PRO_MONTHLY",
    stripeAnnualPriceEnvVar: "STRIPE_PRICE_PRO_ANNUAL",
    entitlements: {
      aiEstimatesPerMonth: 300,
      // "All supported industries" (brief) — a concrete large sentinel
      // rather than Infinity, which is safe in-process but an
      // unnecessary edge case to hand to any future JSON/RSC boundary.
      // packages/config's own `verticals` registry currently has 9
      // entries total, so this comfortably covers "every industry that
      // could plausibly exist" without a circular import between this
      // file and index.ts.
      maxIndustries: 999,
      maxTeamMembers: 10,
      removesTallyvisBranding: true,
      advancedEstimatorCustomization: false,
      automatedQuoteFollowUps: false,
      customerSms: true,
      appointmentReminders: false,
      conversionAnalytics: false,
      revenueOpportunityTracking: false,
      advancedConditionalQuestions: false,
      advancedReporting: false,
      priorityIssueResolution: false,
    },
  },
];

export function getPlan(id: string): Plan | undefined {
  return PLANS.find((plan) => plan.id === id);
}

export function isPlanId(id: string): id is PlanId {
  return PLANS.some((plan) => plan.id === id);
}

export function isBillingInterval(value: string): value is BillingInterval {
  return value === "month" || value === "year";
}

/** The dollar amount actually billed for one plan/interval combination, for display. */
export function priceCentsFor(plan: Plan, interval: BillingInterval): number {
  return interval === "year" ? plan.annualPriceCents : plan.monthlyPriceCents;
}

/**
 * The optional, one-time professional installation fee — deliberately
 * modeled separately from the recurring plan subscription (see
 * docs/decisions/0016 and 0018). A business may instead choose self-install
 * at no cost, which never creates a Stripe charge at all (see
 * `services/api/src/services/subscriptions.ts`'s `chooseSelfInstall`).
 * `amountCents` is the founder-approved, final V1 public price — no longer
 * a placeholder.
 */
export const PROFESSIONAL_INSTALLATION_FEE = {
  kind: "website_installation" as const,
  amountCents: 29900,
  currency: "USD",
  description: "One-time professional website installation & setup",
  /** Name of the env var holding this one-time charge's real Stripe Price id for the running environment — see this file's header comment. */
  stripePriceEnvVar: "STRIPE_PRICE_INSTALLATION",
};
