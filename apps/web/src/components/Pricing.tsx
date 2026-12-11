import Link from "next/link";
import { PLANS, getTrialDaysForNewSubscription } from "@tallyvis/config";
import { Container, SectionHeading, buttonVariants } from "@tallyvis/ui";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 7:
 * Pricing," restyled as charcoal cards on the dark marketing background.
 *
 * STOPPED AND FLAGGED, PER THE BRIEF'S OWN INSTRUCTIONS — NOT A
 * STYLING-ONLY CHANGE: the brief's "intended commercial pricing
 * structure" lists NEW figures (Starter $29/mo, Growth $59/mo, Pro
 * $99/mo, plus annual pricing) that differ from the real, currently live
 * `PLANS` below (Starter $69, Growth $159, Pro $299 —
 * packages/config/src/plans.ts, wired to real Stripe Price ids and real
 * Checkout). The SAME brief also says, directly: "Do not independently
 * hardcode prices that could diverge from checkout," "Use the shared
 * subscription configuration as the source of truth," and "This redesign
 * does not authorize live Stripe modifications." Those three instructions
 * together rule out putting $29/$59/$99 in this file: that would display
 * a price nobody is actually charged. This section therefore still reads
 * PLANS exactly as it did before this redesign — whatever the real plans
 * say, correctly, always matching checkout — restyled only. Updating the
 * real prices (packages/config/src/plans.ts + real Stripe Price objects)
 * is a material billing decision requiring explicit separate owner
 * action; see the implementation report. No annual-billing toggle exists
 * either — `Plan` has no yearly price field and `createCheckoutSessionForPlan`
 * only ever creates a single monthly-interval subscription; adding real
 * annual billing is a new feature, not a redesign, and is out of scope
 * here for the same reason.
 */
const ENTERPRISE_TIER = {
  name: "Enterprise",
  price: "Custom",
  description: "For larger operations with custom needs.",
  features: ["Custom integrations", "Dedicated support", "Custom SLAs"],
};

export function Pricing() {
  const trialDays = getTrialDaysForNewSubscription();
  return (
    <section id="pricing" className="border-t border-dark-line bg-graphite py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Pricing"
          heading="Starting plans."
          description={`Every plan includes a ${trialDays}-day free trial. Pricing reflects where the product is today and will evolve as TallyVis grows.`}
        />

        <Reveal className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => (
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
                    ${(plan.monthlyPriceCents / 100).toFixed(0)}
                  </span>
                  <span className="text-sm text-silver">/month</span>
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
                href={`${SIGNUP_URL}?plan=${plan.id}`}
                className={buttonVariants({
                  variant: plan.featured ? "highlight" : "outline-dark",
                  className: "w-full",
                })}
              >
                Start free
              </Link>
            </div>
          ))}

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
