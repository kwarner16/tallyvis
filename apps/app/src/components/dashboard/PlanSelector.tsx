"use client";

import { useState } from "react";
import { PLANS, priceCentsFor, type PlanId, type BillingInterval } from "@tallyvis/config";
import { buttonVariants, cn } from "@tallyvis/ui";
import type { EntitlementState } from "@tallyvis/api";
import { createCheckoutSessionAction } from "@/lib/subscriptionActions";

/**
 * Phase 14 (see docs/decisions/0016-onboarding-billing-embed.md), hardened
 * for V1 in docs/decisions/0018-stripe-v1-hardening.md, reframed for
 * TallyVis V2 Phase 3 (2026-12). Plans come from `@tallyvis/config`'s
 * `PLANS` — the single authoritative definition also used by apps/web's
 * marketing pricing section, never duplicated here.
 *
 * There is exactly ONE production path to a PAID subscription here:
 * Stripe Checkout, card required. The real no-card trial is no longer
 * granted from this component at all — it's granted automatically at
 * signup (`services/auth.ts`'s `signUp`, before this page can even be
 * reached — see `startTrialForNewBusiness`). This component's job is
 * narrower than its Phase 14 version: convert a trialing/expired/
 * no-access business to paid, with an honest monthly/annual toggle. When
 * billing isn't configured in this environment at all, the button is
 * disabled with an honest explanation rather than failing silently when
 * clicked.
 */
export function PlanSelector({
  initialPlanId,
  initialInterval,
  billingIsConfigured,
  trialDays,
  entitlementState,
  trialEndsAt,
}: {
  initialPlanId?: PlanId;
  initialInterval?: BillingInterval;
  billingIsConfigured: boolean;
  trialDays: number;
  /** Server-computed (see the onboarding page), never decided by this client component — the authoritative check re-runs inside createCheckoutSessionForPlan regardless of what this prop says. */
  entitlementState: EntitlementState;
  /** ISO timestamp, only meaningful while `entitlementState === "trialing"`. */
  trialEndsAt?: string;
}) {
  const [selected, setSelected] = useState<PlanId>(initialPlanId ?? "growth");
  const [interval, setInterval] = useState<BillingInterval>(initialInterval ?? "month");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedPlan = PLANS.find((plan) => plan.id === selected);
  const isTrialing = entitlementState === "trialing";

  async function handleStartCheckout() {
    setStarting(true);
    setError(null);
    const result = await createCheckoutSessionAction(selected, interval);
    if (result.ok) {
      window.location.href = result.data.url;
    } else {
      setError(result.message);
      setStarting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="inline-flex w-fit items-center gap-1 rounded-full border border-line bg-paper-alt p-1">
        {(["month", "year"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setInterval(option)}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
              interval === option ? "bg-accent-strong text-paper" : "text-ink-soft hover:text-ink",
            )}
          >
            {option === "month" ? "Monthly" : "Annual — 2 months free"}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {PLANS.map((plan) => {
          const priceCents = priceCentsFor(plan, interval);
          const displayMonthlyCents = interval === "year" ? Math.round(priceCents / 12) : priceCents;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => setSelected(plan.id)}
              className={cn(
                "flex flex-col gap-3 rounded-2xl border p-5 text-left transition-colors",
                selected === plan.id ? "border-accent-strong bg-accent-soft" : "border-line bg-paper hover:border-ink-faint",
              )}
            >
              {plan.featured ? (
                <span className="w-fit rounded-full bg-accent-strong px-2.5 py-0.5 text-xs font-semibold text-paper">
                  Most popular
                </span>
              ) : null}
              <div>
                <p className="text-base font-semibold text-ink">{plan.name}</p>
                <p className="mt-1 flex items-baseline gap-1">
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    ${(displayMonthlyCents / 100).toFixed(0)}
                  </span>
                  <span className="text-xs text-ink-faint">/month{interval === "year" ? ", billed annually" : ""}</span>
                </p>
                <p className="mt-1 text-xs text-ink-soft">{plan.description}</p>
              </div>
              <ul className="flex flex-col gap-1 text-xs text-ink-soft">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-1.5">
                    <span aria-hidden="true" className="mt-1 h-1 w-1 shrink-0 rounded-sm bg-accent" />
                    {feature}
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : null}

      {/* Makes the choice and its consequence explicit before the button is clicked — which plan, what it costs, and that a card is required. There is no "start a trial" outcome here anymore: the trial (if any) was already granted automatically at signup. */}
      <div className="rounded-xl border border-line bg-paper-alt px-4 py-3 text-sm text-ink-soft">
        {isTrialing ? (
          <>
            <p>
              You&rsquo;re on your free trial{trialEndsAt ? ` until ${new Date(trialEndsAt).toLocaleDateString()}` : ""} —
              no card on file yet.
            </p>
            <p className="mt-1">
              Subscribing to <span className="font-medium text-ink">{selectedPlan?.name}</span> now starts billing{" "}
              <span className="font-medium text-ink">
                ${((priceCentsFor(selectedPlan ?? PLANS[0]!, interval)) / 100).toFixed(0)}
                {interval === "year" ? "/year" : "/month"}
              </span>{" "}
              immediately — it does not extend or stack with the {trialDays}-day trial you already have.
            </p>
          </>
        ) : (
          <p>
            You&rsquo;re selecting <span className="font-medium text-ink">{selectedPlan?.name}</span> —
            <span className="font-medium text-ink">
              {" "}
              ${((priceCentsFor(selectedPlan ?? PLANS[0]!, interval)) / 100).toFixed(0)}
              {interval === "year" ? "/year" : "/month"}
            </span>
            . A card is required, and billing begins immediately.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleStartCheckout}
          disabled={starting || !billingIsConfigured}
          className={buttonVariants({ variant: "highlight" })}
        >
          {starting ? "Starting checkout…" : "Subscribe now"}
        </button>
      </div>
      {!billingIsConfigured ? (
        <p className="text-xs text-ink-faint">
          Billing isn&rsquo;t configured in this environment yet — subscribing requires Stripe credentials to
          be configured.
        </p>
      ) : null}
    </div>
  );
}
