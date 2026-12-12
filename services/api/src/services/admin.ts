import { getPlan } from "@tallyvis/config";
import type { Business, Quote } from "@tallyvis/types";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import type { AuthUser } from "../types";
import { isAdminSession } from "./auth";
import { getBusinessById } from "../repositories/businesses";
import { listUsersForBusiness } from "../repositories/users";
import {
  getSubscriptionByBusinessId,
  listAllSubscriptionsWithBusinessName,
  type Subscription,
  type SubscriptionStatus,
} from "../repositories/subscriptions";
import { getActivePricingConfiguration } from "../repositories/pricingConfigurations";
import { listQuotes as listQuotesForBusiness } from "../repositories/quotes";
import { listCustomers as listCustomersForBusiness } from "../repositories/customers";
import * as adminRepo from "../repositories/admin";
import { countPendingCreatorApplications } from "../repositories/creatorApplications";
import type {
  AdminActivationRow,
  AdminBusinessCounts,
  AdminBusinessListRow,
  AdminBusinessSortBy,
  AdminSortDirection,
  AdminQuoteCounts,
  AdminRecentEventRow,
} from "../repositories/admin";

/**
 * Business logic for the internal TallyVis CEO/Admin dashboard (see
 * docs/decisions/0035-admin-dashboard.md). Every exported function here
 * takes an `AuthSession` and independently re-verifies admin access
 * (`requireAdmin` below) before touching any cross-tenant data — this is
 * the SAME check `apps/app/src/lib/adminSession.ts`'s `requireAdminContext()`
 * already runs for every admin page, deliberately duplicated here so a
 * future admin Server Action/route that forgets to call
 * `requireAdminContext()` still cannot reach real data. Both checks read
 * `users.is_admin` fresh from the database (see `isAdminSession`), never a
 * cached or client-supplied flag.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

/**
 * True only when Stripe's raw status is actually KNOWN to be `past_due` —
 * see docs/decisions/0036-subscription-provider-status.md. A subscription
 * whose `providerStatus` hasn't been synced yet (`undefined` — a legacy
 * row from before that column existed, or one still waiting for its next
 * webhook/reconciliation) is deliberately NOT treated as past due: that
 * would be guessing a fact TallyVis doesn't actually have. It's instead
 * optimistically treated as clean/current, which also matches
 * `hasProductAccess`'s own long-standing behavior of granting access
 * unless there's a concrete reason not to.
 */
export function isSubscriptionPastDue(subscription: { status: SubscriptionStatus; providerStatus?: string }): boolean {
  return subscription.status === "active" && subscription.providerStatus === "past_due";
}

export interface MrrBreakdown {
  /** Clean, current Monthly Recurring Revenue: every `status === "active"` subscription that is NOT known to be past due, at its plan's authoritative `@tallyvis/config` price. */
  activeMrrCents: number;
  /**
   * Recurring value TallyVis is still contractually owed by subscriptions
   * Stripe currently reports as `past_due` — Stripe is still attempting
   * collection (Smart Retries) and the business still has product access
   * during this grace period (see `subscriptions.ts`'s `hasProductAccess`),
   * but this revenue has NOT actually been collected this period. Shown as
   * a separate "exposure" figure rather than folded into `activeMrrCents`
   * — the standard SaaS accounting treatment for delinquent-but-not-yet-
   * churned revenue (see docs/decisions/0036-subscription-provider-status.md's
   * "MRR" section).
   */
  pastDueMrrCents: number;
}

/**
 * What counts as Monthly Recurring Revenue, and why (see
 * docs/decisions/0036-subscription-provider-status.md's "MRR" section for
 * the full reasoning — this definition was revised from the one that
 * originally shipped with docs/decisions/0035-admin-dashboard.md, which
 * could not yet tell past-due subscriptions apart from current ones):
 *
 *   - Only `status === "active"` is ever counted at all. `trialing` is
 *     excluded — Stripe isn't charging the business anything yet.
 *     `canceled`/`expired`/`incomplete` are excluded — no revenue is being
 *     collected.
 *   - Within `"active"`, a subscription Stripe confirms is `past_due`
 *     (see `isSubscriptionPastDue`) contributes to `pastDueMrrCents`
 *     instead of `activeMrrCents` — it is real recurring revenue TallyVis
 *     is owed, but not currently clean/collected, so it is never silently
 *     folded into the headline "active" MRR figure.
 *   - TallyVis V2 Phase 3 (2026-12): the authoritative price is now the
 *     REAL, as-billed `subscriptions.current_price_cents`/
 *     `billing_interval`, captured straight off Stripe's own Price
 *     object by `billingWebhooks.ts`'s `applyStripeSubscription`, never
 *     `@tallyvis/config`'s `PLANS` monthly price — which is now WRONG
 *     for this purpose the moment `PLANS`' own prices change: a business
 *     still paying the pre-Phase-3 $69/$159/$299 (or any other
 *     grandfathered/custom amount) would be misreported at the new
 *     $29/$59/$99 figures if this read config instead of the row's own
 *     stored amount. An annual subscription's stored amount is
 *     normalized to its monthly equivalent (divided by 12) so monthly
 *     and annual customers contribute comparably, as "Monthly Recurring
 *     Revenue" requires. `@tallyvis/config`'s `PLANS` is now only the
 *     FALLBACK, for a row with no real Stripe price captured yet (e.g.
 *     a trial-only subscription, or a gap before the first webhook
 *     lands) — see `resolveMonthlyPriceCents` below.
 *   - One-time charges (`billing_charges` — the $299 installation fee) are
 *     a completely separate table this function never reads, so they can
 *     never be counted as recurring revenue.
 *   - Each business contributes at most once — `subscriptions` has a
 *     `UNIQUE(business_id)` constraint, so there is no double-counting risk
 *     to guard against here.
 */
/**
 * Monthly-equivalent price for one subscription row, preferring the
 * REAL stored Stripe amount over config (see `calculateMrrBreakdown`'s
 * own doc comment for why). An annual `billing_interval` is divided by
 * 12; `undefined`/unknown intervals are treated as monthly, matching
 * every row written before this phase (which has none) and any
 * hand-built test fixture that omits it.
 */
function resolveMonthlyPriceCents(subscription: {
  planId: string;
  currentPriceCents?: number;
  billingInterval?: string;
}): number {
  if (typeof subscription.currentPriceCents === "number") {
    return subscription.billingInterval === "year"
      ? Math.round(subscription.currentPriceCents / 12)
      : subscription.currentPriceCents;
  }
  return getPlan(subscription.planId)?.monthlyPriceCents ?? 0;
}

export function calculateMrrBreakdown(
  subscriptions: {
    status: SubscriptionStatus;
    planId: string;
    providerStatus?: string;
    currentPriceCents?: number;
    billingInterval?: string;
  }[],
): MrrBreakdown {
  let activeMrrCents = 0;
  let pastDueMrrCents = 0;
  for (const subscription of subscriptions) {
    if (subscription.status !== "active") continue;
    const priceCents = resolveMonthlyPriceCents(subscription);
    if (isSubscriptionPastDue(subscription)) {
      pastDueMrrCents += priceCents;
    } else {
      activeMrrCents += priceCents;
    }
  }
  return { activeMrrCents, pastDueMrrCents };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Buckets ISO-8601 timestamps into UTC calendar-day counts over a fixed trailing window — pure JS, no SQL date arithmetic (see repositories/admin.ts's header comment). Every day in the window is present in the output (zero-filled), even with no events, so a chart never has to guess at missing dates. */
function bucketByDay(timestamps: string[], days: number, now: Date): { date: string; count: number }[] {
  const buckets = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10);
    buckets.set(key, 0);
  }
  for (const timestamp of timestamps) {
    const key = timestamp.slice(0, 10);
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return Array.from(buckets.entries()).map(([date, count]) => ({ date, count }));
}

/**
 * Minimal CEO visibility into the self-serve activation funnel (see
 * docs/decisions/0047-self-serve-activation-foundation.md). Deliberately
 * NOT a dedicated analytics platform — just counts/a rate/a median,
 * computed in JS from `businesses.created_at`/`activated_at`, the same
 * "derive from existing timestamp columns" shape `bucketByDay` and
 * `calculateMrrBreakdown` already use in this file.
 */
export interface AdminActivationSummary {
  totalBusinesses: number;
  activatedBusinesses: number;
  /** `activatedBusinesses / totalBusinesses` — `0` (never `NaN`) when there are no businesses yet. */
  activationRate: number;
  /**
   * Median hours from `Business.createdAt` to `Business.activatedAt`,
   * computed ONLY over already-activated businesses. `null` below
   * `MIN_SAMPLE_FOR_MEDIAN` — a median of 1-3 data points reads as false
   * precision, not a real trend; the admin page shows the raw activated
   * count instead in that case rather than a misleading number.
   */
  medianHoursToActivation: number | null;
  /** Always returned (even when `medianHoursToActivation` is `null`) so the UI can say exactly why — "only N activations so far." */
  activationSampleSize: number;
}

const MIN_SAMPLE_FOR_MEDIAN = 5;

function median(sortedValues: number[]): number {
  const mid = Math.floor(sortedValues.length / 2);
  const upper = sortedValues[mid] ?? 0;
  if (sortedValues.length % 2 !== 0) return upper;
  const lower = sortedValues[mid - 1] ?? 0;
  return (lower + upper) / 2;
}

export function calculateActivationSummary(rows: AdminActivationRow[]): AdminActivationSummary {
  const totalBusinesses = rows.length;
  const hoursToActivation = rows
    .filter((r): r is AdminActivationRow & { activatedAt: string } => r.activatedAt !== null)
    .map((r) => (new Date(r.activatedAt).getTime() - new Date(r.createdAt).getTime()) / (60 * 60 * 1000))
    .sort((a, b) => a - b);

  return {
    totalBusinesses,
    activatedBusinesses: hoursToActivation.length,
    activationRate: totalBusinesses === 0 ? 0 : hoursToActivation.length / totalBusinesses,
    medianHoursToActivation: hoursToActivation.length >= MIN_SAMPLE_FOR_MEDIAN ? median(hoursToActivation) : null,
    activationSampleSize: hoursToActivation.length,
  };
}

/**
 * A strict partition of every subscription row into exactly one bucket —
 * `active` here specifically means "active and NOT past due" (see
 * `isSubscriptionPastDue`), so these six counts always sum to the total
 * number of subscription rows, with no overlap and nothing uncounted.
 */
export interface AdminSubscriptionStatusCounts {
  trialing: number;
  active: number;
  pastDue: number;
  canceled: number;
  expired: number;
  incomplete: number;
}

export interface AdminOverview {
  businesses: AdminBusinessCounts;
  activation: AdminActivationSummary;
  subscriptions: AdminSubscriptionStatusCounts;
  mrr: MrrBreakdown;
  quotes: AdminQuoteCounts;
  totalCustomers: number;
  growth: {
    businessesByDay: { date: string; count: number }[];
    quotesByDay: { date: string; count: number }[];
  };
  recentActivity: AdminRecentEventRow[];
  /** Founding Creator Applications V1 (see docs/decisions/0043-creator-applications.md) — the one number this feature's brief says must be impossible for Kyle to miss. */
  creatorApplications: {
    pending: number;
  };
}

const GROWTH_WINDOW_DAYS = 30;
const ACTIVITY_LIMIT_PER_KIND = 15;
const ACTIVITY_FEED_SIZE = 20;

export async function getAdminOverview(db: Queryable, session: AuthSession): Promise<AdminOverview> {
  await requireAdmin(db, session);

  const now = new Date();
  const sevenDaysAgoIso = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const thirtyDaysAgoIso = new Date(now.getTime() - GROWTH_WINDOW_DAYS * DAY_MS).toISOString();

  const [
    businesses,
    activationRows,
    quotes,
    totalCustomers,
    subscriptions,
    businessTimestamps,
    quoteTimestamps,
    recentActivityRaw,
    pendingCreatorApplications,
  ] = await Promise.all([
    adminRepo.getBusinessCounts(db, sevenDaysAgoIso, thirtyDaysAgoIso),
    adminRepo.listBusinessActivationTimestamps(db),
    adminRepo.getQuoteCounts(db, sevenDaysAgoIso, thirtyDaysAgoIso),
    adminRepo.getCustomerCount(db),
    listAllSubscriptionsWithBusinessName(db),
    adminRepo.listBusinessCreatedAtSince(db, thirtyDaysAgoIso),
    adminRepo.listQuoteCreatedAtSince(db, thirtyDaysAgoIso),
    adminRepo.listRecentActivityEvents(db, ACTIVITY_LIMIT_PER_KIND),
    countPendingCreatorApplications(db),
  ]);

  const activation = calculateActivationSummary(activationRows);

  const subscriptionCounts: AdminSubscriptionStatusCounts = {
    trialing: subscriptions.filter((s) => s.status === "trialing").length,
    active: subscriptions.filter((s) => s.status === "active" && !isSubscriptionPastDue(s)).length,
    pastDue: subscriptions.filter((s) => isSubscriptionPastDue(s)).length,
    canceled: subscriptions.filter((s) => s.status === "canceled").length,
    expired: subscriptions.filter((s) => s.status === "expired").length,
    incomplete: subscriptions.filter((s) => s.status === "incomplete").length,
  };

  const recentActivity = recentActivityRaw
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, ACTIVITY_FEED_SIZE);

  return {
    businesses,
    activation,
    subscriptions: subscriptionCounts,
    mrr: calculateMrrBreakdown(subscriptions),
    quotes,
    totalCustomers,
    growth: {
      businessesByDay: bucketByDay(businessTimestamps, GROWTH_WINDOW_DAYS, now),
      quotesByDay: bucketByDay(quoteTimestamps, GROWTH_WINDOW_DAYS, now),
    },
    recentActivity,
    creatorApplications: { pending: pendingCreatorApplications },
  };
}

export interface AdminBusinessListResult {
  rows: AdminBusinessListRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListBusinessesAdminInput {
  search?: string;
  page?: number;
  pageSize?: number;
  sortBy?: AdminBusinessSortBy;
  sortDirection?: AdminSortDirection;
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export async function listBusinessesAdmin(
  db: Queryable,
  session: AuthSession,
  input: ListBusinessesAdminInput,
): Promise<AdminBusinessListResult> {
  await requireAdmin(db, session);

  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(Math.max(1, input.pageSize ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const sortBy = input.sortBy ?? "createdAt";
  const sortDirection = input.sortDirection ?? "desc";

  const [rows, total] = await Promise.all([
    adminRepo.listBusinessesForAdmin(db, {
      search: input.search,
      limit: pageSize,
      offset: (page - 1) * pageSize,
      sortBy,
      sortDirection,
    }),
    adminRepo.countBusinessesForAdmin(db, input.search),
  ]);

  return { rows, total, page, pageSize };
}

export interface AdminBusinessDetail {
  business: Business;
  owner: AuthUser | undefined;
  subscription: Subscription | undefined;
  pricingConfigVersion: number | undefined;
  quoteCount: number;
  customerCount: number;
  acceptedCount: number;
  declinedCount: number;
  recentQuotes: Quote[];
}

const RECENT_QUOTES_LIMIT = 10;

export async function getBusinessDetailAdmin(
  db: Queryable,
  session: AuthSession,
  businessId: string,
): Promise<AdminBusinessDetail | undefined> {
  await requireAdmin(db, session);

  const business = await getBusinessById(db, businessId);
  if (!business) return undefined;

  const [users, subscription, pricingConfig, quotes, customers] = await Promise.all([
    listUsersForBusiness(db, businessId),
    getSubscriptionByBusinessId(db, businessId),
    getActivePricingConfiguration(db, businessId),
    listQuotesForBusiness(db, businessId),
    listCustomersForBusiness(db, businessId),
  ]);

  return {
    business,
    owner: users[0],
    subscription,
    pricingConfigVersion: pricingConfig?.version,
    quoteCount: quotes.length,
    customerCount: customers.length,
    acceptedCount: quotes.filter((q) => q.status === "accepted").length,
    declinedCount: quotes.filter((q) => q.status === "declined").length,
    recentQuotes: quotes.slice(0, RECENT_QUOTES_LIMIT),
  };
}

export interface AdminSubscriptionRow {
  businessId: string;
  businessName: string;
  planId: string;
  status: SubscriptionStatus;
  /** Stripe's raw status, if known yet — see `Subscription.providerStatus`'s own comment. */
  providerStatus?: string;
  isPastDue: boolean;
  /** This plan's authoritative monthly price, shown regardless of bucket — "what this subscription is worth," whether or not it's currently counted toward MRR. */
  recurringCents: number;
  /** Which `MrrBreakdown` bucket (if any) `recurringCents` currently counts toward. */
  mrrBucket: "active" | "past_due" | "none";
  trialUsedAt?: string;
  trialEndsAt?: string;
  createdAt: string;
  canceledAt?: string;
}

const FULL_ACTIVITY_LIMIT_PER_KIND = 40;
const FULL_ACTIVITY_FEED_SIZE = 75;

/** The full-page `/admin/activity` feed — same derivation as `getAdminOverview`'s embedded one, just with a larger window, fetched independently so that page doesn't have to pull the whole overview (counts, MRR, growth buckets) just to show more history. */
export async function listRecentActivityAdmin(db: Queryable, session: AuthSession): Promise<AdminRecentEventRow[]> {
  await requireAdmin(db, session);
  const events = await adminRepo.listRecentActivityEvents(db, FULL_ACTIVITY_LIMIT_PER_KIND);
  return events
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, FULL_ACTIVITY_FEED_SIZE);
}

export async function listSubscriptionsAdmin(db: Queryable, session: AuthSession): Promise<AdminSubscriptionRow[]> {
  await requireAdmin(db, session);

  const subscriptions = await listAllSubscriptionsWithBusinessName(db);
  return subscriptions
    .map((subscription) => {
      const pastDue = isSubscriptionPastDue(subscription);
      const mrrBucket: AdminSubscriptionRow["mrrBucket"] =
        subscription.status !== "active" ? "none" : pastDue ? "past_due" : "active";
      return {
        businessId: subscription.businessId,
        businessName: subscription.businessName,
        planId: subscription.planId,
        status: subscription.status,
        providerStatus: subscription.providerStatus,
        isPastDue: pastDue,
        recurringCents: getPlan(subscription.planId)?.monthlyPriceCents ?? 0,
        mrrBucket,
        trialUsedAt: subscription.trialUsedAt,
        trialEndsAt: subscription.trialEndsAt,
        createdAt: subscription.createdAt,
        canceledAt: subscription.canceledAt,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
