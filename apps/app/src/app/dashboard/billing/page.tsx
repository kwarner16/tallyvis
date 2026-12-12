import Link from "next/link";
import { getPlan } from "@tallyvis/config";
import {
  billingConfigured,
  getAiUsageSummaryForSession,
  getSubscriptionReconciled,
  hasComplimentaryAccess,
  listBillingCharges,
  resolveEffectiveStatus,
} from "@tallyvis/api";
import { buttonVariants } from "@tallyvis/ui";
import { requireContext } from "@/lib/session";
import { InstallationChoice } from "@/components/dashboard/InstallationChoice";
import { ManageBillingButton } from "@/components/dashboard/ManageBillingButton";
import { FoundingCreatorAccessNotice } from "@/components/dashboard/FoundingCreatorAccessNotice";
import { grantedTrialDays } from "@/lib/trialDisplay";

const STATUS_LABELS: Record<string, string> = {
  trialing: "Trialing",
  active: "Active",
  canceled: "Canceled",
  expired: "Expired",
  incomplete: "Incomplete",
};

const CHARGE_STATUS_LABELS: Record<string, string> = { pending: "Pending", paid: "Paid", waived: "Waived" };

/** Kept outside the component body — this Server Component intentionally reads "now" fresh on every request (it's never memoized/re-rendered client-side), but a plain helper function keeps the impure `Date.now()` call out of the component/render body itself. */
function daysRemainingUntil(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}


/**
 * Phase 14 — subscription/trial status + the one-time installation fee,
 * modeled and displayed as a SEPARATE concept from the recurring plan.
 * See docs/decisions/0016-onboarding-billing-embed.md.
 */
export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; installation?: string }>;
}) {
  const { db, session } = await requireContext();
  const { checkout, installation } = await searchParams;
  const subscription = await getSubscriptionReconciled(db, session);
  const charges = await listBillingCharges(db, session);
  const installationCharge = charges.find((charge) => charge.kind === "website_installation");
  const complimentaryAccess = await hasComplimentaryAccess(db, session.businessId);

  if (!subscription) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Billing</h1>
        {complimentaryAccess ? (
          <FoundingCreatorAccessNotice />
        ) : (
          <div className="rounded-2xl border border-line bg-paper p-6">
            <p className="text-sm text-ink-soft">You haven&rsquo;t chosen a plan yet.</p>
            <Link href="/dashboard/onboarding" className={buttonVariants({ variant: "primary", className: "mt-4" })}>
              Choose a plan
            </Link>
          </div>
        )}
      </div>
    );
  }

  const plan = getPlan(subscription.planId);
  const effectiveStatus = resolveEffectiveStatus(subscription);
  const aiUsage = await getAiUsageSummaryForSession(db, session);
  const trialDaysRemaining =
    effectiveStatus === "trialing" && subscription.trialEndsAt ? daysRemainingUntil(subscription.trialEndsAt) : null;
  // Display-only — never the raw `effectiveStatus` a complimentary creator's
  // actual access decision would use (that's `hasComplimentaryAccess`,
  // checked above, which never touches this derived label at all). Swaps
  // only the word shown in the status pill when complimentary access would
  // otherwise make it read "Expired" — everywhere else on this page keeps
  // using the real `effectiveStatus`/`subscription.status`, per "Stripe
  // subscription/trial status remains subscription/trial status."
  const badgeStatus = complimentaryAccess && effectiveStatus === "expired" ? subscription.status : effectiveStatus;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Billing</h1>

      {complimentaryAccess ? <FoundingCreatorAccessNotice /> : null}

      {checkout === "success" ? (
        <p className="rounded-lg border border-accent bg-accent-soft px-4 py-2.5 text-sm text-accent-strong">
          Checkout complete — your subscription will update automatically once confirmed.
        </p>
      ) : null}
      {checkout === "canceled" ? (
        <p className="rounded-lg border border-line bg-paper-alt px-4 py-2.5 text-sm text-ink-soft">
          Checkout was canceled — no changes were made.
        </p>
      ) : null}
      {installation === "success" ? (
        <p className="rounded-lg border border-accent bg-accent-soft px-4 py-2.5 text-sm text-accent-strong">
          Installation payment complete — it will show as paid below once confirmed.
        </p>
      ) : null}
      {installation === "canceled" ? (
        <p className="rounded-lg border border-line bg-paper-alt px-4 py-2.5 text-sm text-ink-soft">
          Installation checkout was canceled — no changes were made.
        </p>
      ) : null}

      <div className="rounded-2xl border border-line bg-paper p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Current plan</p>
            <p className="mt-1 text-lg font-semibold text-ink">{plan?.name ?? subscription.planId}</p>
          </div>
          <span
            className={
              subscription.cancelAtPeriodEnd
                ? "rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800"
                : "rounded-full bg-paper-alt px-3 py-1 text-xs font-medium text-ink-soft"
            }
          >
            {STATUS_LABELS[badgeStatus] ?? badgeStatus}
            {subscription.cancelAtPeriodEnd ? " · Canceling" : ""}
          </span>
        </div>
        {trialDaysRemaining !== null ? (
          <p className="mt-3 text-sm text-ink-soft">
            {trialDaysRemaining > 0
              ? `${trialDaysRemaining} of ${grantedTrialDays(subscription.trialStartedAt, subscription.trialEndsAt!)} trial days remaining.`
              : "Your trial ends today."}
          </p>
        ) : null}
        {effectiveStatus === "expired" && !complimentaryAccess ? (
          <p className="mt-3 text-sm text-ink-soft">
            Your trial has ended. Reactivate to keep creating quotes from the dashboard.
          </p>
        ) : null}
        <div className="mt-4 rounded-xl border border-line bg-paper-alt px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">AI-assisted estimates</p>
          <p className="mt-1 text-sm text-ink-soft">
            <span className="font-medium text-ink">
              {aiUsage.used} of {aiUsage.limit}
            </span>{" "}
            used
            {effectiveStatus === "trialing"
              ? " for your whole trial."
              : subscription.currentPeriodEnd
                ? ` — resets ${new Date(subscription.currentPeriodEnd).toLocaleDateString(undefined, {
                    month: "long",
                    day: "numeric",
                  })}.`
                : " this billing period."}
          </p>
          <p className="mt-1 text-xs text-ink-faint">
            Manual estimating is always available, even after this allowance is used.
          </p>
        </div>
        {subscription.cancelAtPeriodEnd && subscription.cancelAt ? (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Cancellation scheduled — you&rsquo;ll keep full access until{" "}
            <span className="font-medium">
              {new Date(subscription.cancelAt).toLocaleDateString(undefined, {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </span>
            , then your subscription will end. Manage billing to change your mind before then.
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/*
            A business with a real Stripe Customer already on file and a
            still-live subscription (trialing/active) must change plans
            through the Customer Portal (below), which updates that SAME
            subscription's price — never by starting a new Checkout
            here, which `createCheckoutSessionForPlan` now refuses
            server-side anyway (see its own comment: re-running Checkout
            while already subscribed used to silently create a second,
            parallel real Stripe subscription — 2026-09 incident). Only
            offer a fresh Checkout when there's genuinely nothing live to
            manage: no Customer yet, or Stripe confirmed the previous
            subscription actually ended.

            Also never offered to a complimentary Founding Creator —
            their access doesn't depend on this subscription, so there is
            nothing to "reactivate" (requirement: never send a
            complimentary creator into Stripe checkout merely because
            their underlying trial/subscription expired).
          */}
          {complimentaryAccess || (subscription.billingCustomerId && (effectiveStatus === "trialing" || effectiveStatus === "active")) ? null : (
            <Link href="/dashboard/onboarding" className={buttonVariants({ variant: "outline" })}>
              {effectiveStatus === "active" ? "Change plan" : "Reactivate / change plan"}
            </Link>
          )}
          {subscription.billingCustomerId ? <ManageBillingButton /> : null}
        </div>
        {subscription.billingCustomerId && (effectiveStatus === "trialing" || effectiveStatus === "active") ? (
          <p className="mt-2 text-xs text-ink-faint">To switch plans, use &ldquo;Manage billing&rdquo; below.</p>
        ) : null}
        {!billingConfigured() ? (
          <p className="mt-3 text-xs text-ink-faint">
            Billing isn&rsquo;t configured in this environment — trial state is fully functional; paid
            checkout requires Stripe credentials to be configured.
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Website installation</p>
        {!installationCharge ? (
          <div className="mt-3">
            <InstallationChoice />
          </div>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            <li className="flex items-center justify-between text-sm">
              <span className="text-ink-soft">
                {installationCharge.amountCents === 0 ? "Installation" : "Professional installation & setup"}
              </span>
              <span className="flex items-center gap-3">
                <span className="font-mono text-ink">${(installationCharge.amountCents / 100).toFixed(2)}</span>
                <span className="rounded-full bg-paper-alt px-2 py-0.5 text-xs text-ink-faint">
                  {CHARGE_STATUS_LABELS[installationCharge.status] ?? installationCharge.status}
                </span>
              </span>
            </li>
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-faint">No setup fee right now — see the Website page to get connected.</p>
      </div>
    </div>
  );
}
