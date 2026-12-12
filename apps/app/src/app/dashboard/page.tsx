import Link from "next/link";
import type { Quote } from "@tallyvis/types";
import { buttonVariants } from "@tallyvis/ui";
import {
  getActivationStatus,
  getCurrentBusiness,
  getOnboardingStatus,
  getSubscription,
  hasComplimentaryAccess,
  listQuotes,
  resolveEffectiveStatus,
} from "@tallyvis/api";
import { requireContext } from "@/lib/session";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { QuoteList } from "@/components/dashboard/QuoteList";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { OnboardingChecklist } from "@/components/dashboard/OnboardingChecklist";
import { FoundingCreatorAccessNotice } from "@/components/dashboard/FoundingCreatorAccessNotice";

const ACTIVE_STATUSES: Quote["status"][] = [
  "new",
  "needs_review",
  "more_information",
  "approved",
  "sent",
];

export default async function DashboardHomePage() {
  const { db, session } = await requireContext();
  const quotes = await listQuotes(db, session);
  const business = await getCurrentBusiness(db, session);
  const subscription = await getSubscription(db, session);
  const complimentaryAccess = await hasComplimentaryAccess(db, session.businessId);
  const activation = await getActivationStatus(db, session);
  const onboardingStatus = await getOnboardingStatus(db, session);

  // Only "test-estimate" (= `activation.isActivated`) is the real
  // activation signal — a real quote through the real public estimator,
  // stamped once at the moment it happens (see
  // services/activation.ts's `recordActivationFromPublicEstimatorSubmission`,
  // called from `createQuotePublic`). "website" is shown first because
  // it's the natural first step, but its `done` state
  // (`embedEverLoaded`) is honestly a soft signal — the same embed route
  // also loads from this page's own live preview, so it doesn't prove
  // real external installation. See ADR 0043's "Causal activation"
  // addendum.
  const requiredChecklistItems = [
    {
      key: "website",
      label: "Add Tallyvis to your website",
      href: "/dashboard/website",
      done: activation.embedEverLoaded,
      description: "Install the snippet so real customers can reach your estimator.",
    },
    {
      key: "test-estimate",
      label: "Run a test estimate",
      // Your OWN real public estimator, not the un-embedded `/estimate`
      // demo — since ADR 0027, that demo never writes a quote at all, so
      // this item could never actually complete through it.
      href: `/embed/${business.publicEmbedId}`,
      done: activation.isActivated,
      description: "This is what actually activates your account — safe to submit a real test.",
    },
  ];

  // "Choose a plan" deliberately isn't here — it already has its own
  // banner below, and it's a monetization step, not part of getting the
  // product working. See ADR 0043.
  const optionalChecklistItems = [
    { key: "pricing", label: "Review your pricing", href: "/dashboard/pricing", done: activation.pricingCustomized },
    { key: "branding", label: "Add your branding", href: "/dashboard/settings", done: activation.estimatorBranded },
  ];

  const newCount = quotes.filter((q) => q.status === "new").length;
  const needsReviewCount = quotes.filter((q) => q.status === "needs_review").length;
  const sentCount = quotes.filter((q) => q.status === "sent").length;
  const acceptedCount = quotes.filter((q) => q.status === "accepted").length;
  const pipelineTotal = quotes
    .filter((q) => ACTIVE_STATUSES.includes(q.status))
    .reduce((sum, q) => sum + q.estimate.total, 0);

  const recentQuotes = quotes.slice(0, 5);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Good morning.
          </h1>
          <p className="text-ink-soft">Here&rsquo;s what&rsquo;s happening with your quotes.</p>
        </div>
        <Link href="/dashboard/quotes/new" className={buttonVariants({ variant: "primary" })}>
          New quote
        </Link>
      </div>

      {!onboardingStatus.businessInfoConfirmed ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent bg-accent-soft p-5">
          <div>
            <p className="text-sm font-semibold text-accent-strong">Finish setting up your estimator</p>
            <p className="text-sm text-ink-soft">
              A short, guided setup — business info, pricing, and your estimator&rsquo;s look — about
              five minutes.
            </p>
          </div>
          <Link href="/dashboard/setup" className={buttonVariants({ variant: "highlight" })}>
            Continue setup
          </Link>
        </div>
      ) : null}

      {complimentaryAccess ? (
        <FoundingCreatorAccessNotice />
      ) : !subscription ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-paper-alt p-5">
          <div>
            <p className="text-sm font-semibold text-ink">You have full access right now — no card needed.</p>
            <p className="text-sm text-ink-soft">
              Pick a plan whenever you&rsquo;re ready; it won&rsquo;t change anything you&rsquo;ve set
              up.
            </p>
          </div>
          <Link href="/dashboard/onboarding" className={buttonVariants({ variant: "outline" })}>
            View plans
          </Link>
        </div>
      ) : resolveEffectiveStatus(subscription) === "expired" ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 p-5">
          <div>
            <p className="text-sm font-semibold text-red-700">Your trial has ended</p>
            <p className="text-sm text-red-700/80">Reactivate your plan to keep creating quotes.</p>
          </div>
          <Link href="/dashboard/billing" className={buttonVariants({ variant: "primary" })}>
            Reactivate
          </Link>
        </div>
      ) : null}

      <OnboardingChecklist requiredItems={requiredChecklistItems} optionalItems={optionalChecklistItems} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard label="New quotes" value={String(newCount)} />
        <MetricCard label="Needs review" value={String(needsReviewCount)} />
        <MetricCard label="Quotes sent" value={String(sentCount)} />
        <MetricCard label="Accepted" value={String(acceptedCount)} />
        <MetricCard
          label="Estimated pipeline"
          value={`$${pipelineTotal.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
        />
      </div>

      <div className="flex flex-col gap-4" data-tour="dashboard-recent-quotes">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">Recent quotes</h2>
          <Link href="/dashboard/quotes" className={buttonVariants({ variant: "outline" })}>
            View all
          </Link>
        </div>
        {recentQuotes.length > 0 ? (
          <QuoteList quotes={recentQuotes} />
        ) : (
          <EmptyState
            heading="No quotes yet."
            description="Quotes submitted through the estimator will show up here."
          />
        )}
      </div>
    </div>
  );
}
