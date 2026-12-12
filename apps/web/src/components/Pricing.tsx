"use client";

import { useState } from "react";
import Link from "next/link";
import { PLANS, priceCentsFor, getTrialDaysForNewSubscription, type BillingInterval } from "@tallyvis/config";
import { Container, SectionHeading, buttonVariants } from "@tallyvis/ui";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 — "Section 8: Pricing" (Phase 2.1 renumbering; background
 * unchanged — kept dark: "obsidian or graphite").
 *
 * TallyVis V2 Phase 3 (2026-12): this section now reads the REAL, live
 * `PLANS` (Starter $29/$290, Growth $59/$590, Pro $99/$990 —
 * packages/config/src/plans.ts) with genuinely wired billing behind it
 * (annual Stripe Price ids, a real no-card trial automatically granted at
 * signup) — Phase 2/2.1's "do not display these prices until billing
 * supports them" gate is the reason this section held the OLD $69/$159/
 * $299 figures through two prior phases; that gate is now satisfied. A
 * monthly/annual toggle is included below since `Plan` now carries both
 * `annualPriceCents` and a separate `stripeAnnualPriceEnvVar` (never
 * diverging from what `createCheckoutSessionForPlan`/`PlanSelector`
 * actually charge for the same selection).
 */
const ENTERPRISE_TIER = {
  name: "Enterprise",
  price: "Custom",
  description: "For larger operations with custom needs.",
  features: ["Custom integrations", "Dedicated support", "Custom SLAs"],
};

export function Pricing() {
  const trialDays = getTrialDaysForNewSubscription();
  const [interval, setInterval] = useState<BillingInterval>("month");
  return (
    <section id="pricing" className="border-t border-dark-line bg-graphite py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Pricing"
          heading="Starting plans."
          description={`Every plan includes a ${trialDays}-day free trial — no credit card required to start. Pricing reflects where the product is today and will evolve as TallyVis grows.`}
        />

        <div className="mx-auto inline-flex w-fit items-center gap-1 rounded-full border border-dark-line bg-surface-elevated p-1">
          {(["month", "year"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setInterval(option)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                interval === option ? "bg-highlight text-highlight-foreground" : "text-silver hover:text-white"
              }`}
            >
              {option === "month" ? "Monthly" : "Annual — 2 months free"}
            </button>
          ))}
        </div>

        <Reveal className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => {
            const priceCents = priceCentsFor(plan, interval);
            const displayMonthlyCents = interval === "year" ? Math.round(priceCents / 12) : priceCents;
            return (
              <div
                key={plan.id}
                className={`flex flex-col gap-6 rounded-2xl border p-6 ${
                  plan.featured
                    ? "border-accent-on-dark bg-charcoal-900"
                    : "border-dark-line bg-surface-elevated"
                }`}
              >
                {plan.featured ? (
                  <span className="w-fit rounded-full bg-highlight px-3 py-1 text-xs font-semibold text-highlight-foreground">
                    Most popular
                  </span>
                ) : null}
                <div>
                  <p className="text-lg font-semibold text-white">{plan.name}</p>
                  <p className="mt-2 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold tracking-tight text-white">
                      ${(displayMonthlyCents / 100).toFixed(0)}
                    </span>
                    <span className="text-sm text-silver">/month{interval === "year" ? ", billed annually" : ""}</span>
                  </p>
                  <p className="mt-2 text-sm text-silver">{plan.description}</p>
                </div>
                <ul className="flex flex-1 flex-col gap-2 text-sm text-silver">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1 h-1.5 w-1.5 shrink-0 rounded-sm bg-accent-on-dark"
                      />
                      {feature}
                    </li>
                  ))}
                </ul>
                <Link
                  href={`${SIGNUP_URL}?plan=${plan.id}&interval=${interval}`}
                  className={buttonVariants({
                    variant: plan.featured ? "highlight" : "outline-dark",
                    className: "w-full",
                  })}
                >
                  Start free
                </Link>
              </div>
            );
          })}

          <div className="flex flex-col gap-6 rounded-2xl border border-dark-line bg-surface-elevated p-6">
            <div>
              <p className="text-lg font-semibold text-white">{ENTERPRISE_TIER.name}</p>
              <p className="mt-2 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight text-white">
                  {ENTERPRISE_TIER.price}
                </span>
              </p>
              <p className="mt-2 text-sm text-silver">{ENTERPRISE_TIER.description}</p>
            </div>
            <ul className="flex flex-1 flex-col gap-2 text-sm text-silver">
              {ENTERPRISE_TIER.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1 h-1.5 w-1.5 shrink-0 rounded-sm bg-accent-on-dark"
                  />
                  {feature}
                </li>
              ))}
            </ul>
            <Link
              href="/contact"
              className={buttonVariants({ variant: "outline-dark", className: "w-full" })}
            >
              Talk to us
            </Link>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
