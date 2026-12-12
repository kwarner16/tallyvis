import {
  getPlan,
  isPlanId,
  isBillingInterval,
  priceCentsFor,
  getTrialDaysForNewSubscription,
  PROFESSIONAL_INSTALLATION_FEE,
  type PlanId,
} from "@tallyvis/config";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import * as subscriptionsRepo from "../repositories/subscriptions";
import type { Subscription, SubscriptionStatus } from "../repositories/subscriptions";
import * as billingChargesRepo from "../repositories/billingCharges";
import type { BillingCharge } from "../repositories/billingCharges";
import { getBusinessById } from "../repositories/businesses";
import { hasEmailAlreadyUsedTrial, recordTrialGrant } from "../repositories/trialGrants";
import {
  createCheckoutSession as providerCreateCheckoutSession,
  createPortalSession as providerCreatePortalSession,
  retrieveSubscription as providerRetrieveSubscription,
  isBillingConfigured,
  resolveStripePriceId,
  resolveInstallationPriceId,
} from "../billing";
import { buildSubscriptionPatchFromStripe } from "./billingWebhooks";

export type { Subscription, SubscriptionStatus } from "../repositories/subscriptions";
export type { BillingCharge } from "../repositories/billingCharges";

/**
 * Best-effort, single-process in-flight guard against duplicate Stripe
 * Checkout Sessions — the same documented-limitation pattern
 * `passwordReset.ts`'s request cooldown already uses (not a distributed
 * lock; sufficient for this single-instance deployment, not sufficient
 * once this app runs as multiple concurrent serverless instances — see
 * `checkoutIdempotencyKey` below for the distributed-safe complement).
 *
 * Without this, `createCheckoutSessionForPlan`/`createInstallationCheckoutSession`
 * each read existing state, then `await` a real Stripe API call, then
 * write back — a second call for the same business landing in that
 * `await` window sees the same stale "no checkout in progress" state and
 * creates a SECOND real Stripe Checkout Session before either write
 * lands. For the installation charge specifically, `billing_charges` has
 * no unique constraint on `(business_id, kind)` (unlike `subscriptions`,
 * which has `UNIQUE(business_id)`), so this could create two separate
 * pending $299 charges — and if a business completed both real Stripe
 * sessions, an actual double charge. Discovered during the Stripe V1
 * hardening audit (see docs/decisions/0018-stripe-v1-hardening.md), not
 * as a reported production incident.
 *
 * This guard alone rejects a concurrent SECOND request outright (fast,
 * friendly "already in progress" error, zero Stripe calls). It's kept as
 * defense-in-depth even now that a Stripe idempotency key exists: it's
 * instant and free, while the key only helps once a request has already
 * reached this process and called Stripe.
 */
const inFlightCheckouts = new Set<string>();

function beginCheckout(businessId: string): void {
  if (inFlightCheckouts.has(businessId)) {
    throw new Error("A checkout is already in progress for this business. Please wait a moment and try again.");
  }
  inFlightCheckouts.add(businessId);
}

function endCheckout(businessId: string): void {
  inFlightCheckouts.delete(businessId);
}

/**
 * Derives a Stripe idempotency key scoped to one LOGICAL checkout attempt
 * — the distributed-safe complement to the in-process guard above, and
 * the one that actually matters once this app runs as more than one
 * server instance (the in-process `Set` above is invisible across
 * processes; two different instances handling a near-simultaneous
 * request for the same business would otherwise each think they're the
 * only one in flight).
 *
 * Key lifecycle: `scopeVersion` is some value that's stable for as long
 * as "this same attempt" is still outstanding, and changes once it
 * genuinely resolves — callers pass the relevant row's own `updatedAt`
 * (a subscription's or a billing charge's). Two requests landing before
 * either one has written back (a double-click, two tabs, a retried
 * request) read the SAME `updatedAt` and therefore produce the SAME key,
 * so Stripe returns its original result for the second one instead of
 * creating a duplicate object. A genuinely LATER attempt — after a
 * webhook has updated the row, changing `updatedAt` — naturally derives a
 * different key, so it's never permanently blocked. Even if `updatedAt`
 * somehow never changed, Stripe itself expires an idempotency key's
 * dedup record after 24 hours, which is also comfortably longer than a
 * Checkout Session's own default expiry — so a stale key can never
 * outlive the very session it would have deduplicated against.
 */
function checkoutIdempotencyKey(kind: "subscription" | "installation", businessId: string, scopeVersion: string): string {
  return `tallyvis:${kind}-checkout:${businessId}:${scopeVersion}`;
}

/**
 * Phase 14 SaaS plan/trial/subscription foundation (see
 * docs/decisions/0016-onboarding-billing-embed.md), hardened for V1 in
 * docs/decisions/0018-stripe-v1-hardening.md.
 *
 * `subscriptions` deliberately has NO row for a business until it
 * actually starts a trial or subscribes. Access decisions are computed
 * here, server-side, from stored state — never inferred from what a UI
 * happens to be showing.
 */

export async function getSubscription(db: Queryable, session: AuthSession): Promise<Subscription | undefined> {
  return subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);
}

/**
 * Same lookup as `getSubscription`, for the one caller with no
 * `AuthSession`: the unauthenticated public estimator (`createQuotePublic`).
 * `businessId` there is always server-resolved from a validated embed id,
 * never client-supplied — see `resolveEmbedBusiness` — so this carries the
 * same trust boundary `getSubscription` gets from a validated session.
 */
export async function getSubscriptionByBusinessId(db: Queryable, businessId: string): Promise<Subscription | undefined> {
  return subscriptionsRepo.getSubscriptionByBusinessId(db, businessId);
}

/**
 * Self-heals a subscription genuinely stuck at `incomplete` despite already
 * having a real Stripe subscription id — the exact "webhook was missed or
 * delayed" gap a 2026-09 production incident surfaced (see
 * `createCheckoutSessionForPlan`'s duplicate-subscription guard and the
 * billing dashboard page, the two callers of this function). Deliberately
 * NOT called from `getSubscription`/`hasProductAccess` — those are on the
 * hot entitlement path (every `createQuote` call, every dashboard page
 * load), and adding a live Stripe API call there would mean Stripe traffic
 * proportional to app usage rather than to the rare "actually stuck"
 * case. Bounded instead to exactly the two places a human is already
 * taking a deliberate billing action (viewing the billing page, or trying
 * to choose a plan again) — and even there, only when there's a concrete
 * reason to suspect staleness (`status === "incomplete"` AND a
 * `providerSubscriptionId` already on file — i.e. Checkout completed for
 * real, but no subscription-lifecycle webhook has landed yet). A
 * healthy trialing/active/canceled/expired row, or one with no Stripe
 * subscription yet, never reaches Stripe here at all.
 *
 * Fails safe: any error reaching Stripe (network blip, momentarily
 * misconfigured credentials) is swallowed and the original, unreconciled
 * subscription is returned unchanged — this is a best-effort freshness
 * check, never a hard dependency of rendering the billing page or
 * evaluating the duplicate-subscription guard.
 */
export async function reconcileSubscriptionFromStripe(
  db: Queryable,
  subscription: Subscription,
): Promise<Subscription> {
  if (subscription.status !== "incomplete" || !subscription.providerSubscriptionId || !isBillingConfigured()) {
    return subscription;
  }

  let stripeSub;
  try {
    stripeSub = await providerRetrieveSubscription(subscription.providerSubscriptionId);
  } catch (err) {
    console.error("reconcileSubscriptionFromStripe: could not reach Stripe, leaving local state as-is:", err);
    return subscription;
  }

  const patch = buildSubscriptionPatchFromStripe(stripeSub);
  return subscriptionsRepo.upsertSubscription(db, subscription.businessId, {
    planId: patch.resolvedPlanId ?? subscription.planId,
    status: patch.status,
    providerStatus: patch.providerStatus,
    trialStartedAt: patch.trialStartedAt,
    trialEndsAt: patch.trialEndsAt,
    currentPeriodStart: patch.currentPeriodStart,
    currentPeriodEnd: patch.currentPeriodEnd,
    canceledAt: patch.canceledAt,
    clearCanceledAt: patch.clearCanceledAt,
    cancelAtPeriodEnd: patch.cancelAtPeriodEnd,
    cancelAt: patch.cancelAt,
  });
}

/** Same as `getSubscription`, but self-heals a stuck `incomplete` row first (see `reconcileSubscriptionFromStripe`) — used only by the billing dashboard page, never the entitlement gate. */
export async function getSubscriptionReconciled(db: Queryable, session: AuthSession): Promise<Subscription | undefined> {
  const subscription = await subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);
  if (!subscription) return subscription;
  return reconcileSubscriptionFromStripe(db, subscription);
}

/**
 * The subscription's status as of right now, resolving a trial that has
 * passed its `trialEndsAt` to "expired" even if no background job has
 * flipped the stored `status` yet — computed at read time so access
 * decisions are never stale. The stored `status` itself is only ever
 * changed by an explicit action (`startTrial`, a webhook event).
 */
export function resolveEffectiveStatus(subscription: Subscription, now: number = Date.now()): SubscriptionStatus {
  if (subscription.status === "trialing" && subscription.trialEndsAt) {
    if (new Date(subscription.trialEndsAt).getTime() < now) return "expired";
  }
  return subscription.status;
}

/**
 * The pure subscription-status half of the access decision. Requires an
 * effective status of "trialing" or "active" — "active" also covers
 * Stripe's own `past_due` grace period (see `billingWebhooks.ts`'s
 * status-mapping table): Stripe's Smart Retries are already attempting
 * recovery, and revoking access the moment a single payment attempt
 * fails, ahead of a transient webhook delay or before retries are
 * exhausted, would lock out a business over what's often a temporary
 * card issue.
 *
 * TallyVis V2 Phase 3 (2026-12) — `undefined` (no subscription row at
 * all) now returns `false`, NOT `true`. This is a deliberate reversal of
 * Phase 14's original "no row = legacy access" rule — see
 * `services/api/src/services/entitlements.ts`'s own module comment for
 * the full reasoning and the migration (0028) that makes this safe for
 * every business that already existed under the old rule. Callers that
 * need the FULL access decision (complimentary access, the new
 * explicit-grandfather flag, usage limits) should use
 * `entitlements.ts`'s `requireAccess`/`resolveEntitlementState` instead
 * of calling this function directly — `services/quotes.ts`'s gate
 * functions already do. This function remains exported, correct in
 * isolation, and covered by its own tests for the narrower "given a
 * subscription row, what does ITS status alone imply" question.
 */
export function hasProductAccess(subscription: Subscription | undefined, now: number = Date.now()): boolean {
  if (!subscription) return false;
  const status = resolveEffectiveStatus(subscription, now);
  return status === "trialing" || status === "active";
}

/**
 * DB-only, no-card trial start — called from an AUTHENTICATED session,
 * for a business that's already signed up (e.g. explicitly re-selecting
 * a plan from `/dashboard/onboarding`). Phase 14's Stripe V1 hardening
 * pass (docs/decisions/0018) deliberately retired this from any
 * customer-facing signup affordance, requiring Stripe Checkout (and a
 * card) for every trial; TallyVis V2 Phase 3 (2026-12) REVERSES that
 * decision at the owner's explicit direction — see
 * `packages/config/src/trial.ts`'s own header comment. The actual
 * automatic grant at signup now happens via
 * `startTrialForNewBusiness` below, called from inside the signup
 * transaction itself (`services/auth.ts`/`services/googleAuth.ts`),
 * before any session exists — this function remains for the narrower
 * "already-authenticated business wants to (re)select a plan" case, and
 * for this file's own test suite.
 *
 * Idempotent with respect to the trial clock (hardening from a
 * post-launch audit): re-selecting a plan while already `trialing` or
 * `active` — including switching to a DIFFERENT plan mid-trial — only
 * changes `planId`, it never resets `trialStartedAt`/`trialEndsAt`. A
 * fresh trial window is only granted when there's no subscription row
 * yet, or the existing one is `canceled`/`expired`/`incomplete` (a
 * genuine (re)start) — and even then, only if `trialUsedAt` isn't
 * already set (see `isTrialEligible` below); this function does NOT
 * re-check the `trial_grants` email ledger itself (that's `services/auth.ts`'s
 * job, at the one real entry point a NEW trial-eligible email can ever
 * appear), so a business re-selecting a plan after its trial already ran
 * out correctly gets NO new trial, only a path straight to paid Checkout.
 */
export async function startTrial(db: Queryable, session: AuthSession, planId: string): Promise<Subscription> {
  if (!isPlanId(planId)) {
    throw new Error(`Unknown plan "${planId}".`);
  }

  const existing = await subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);
  const alreadyEntitled = existing && (existing.status === "trialing" || existing.status === "active");
  const business = await getBusinessById(db, session.businessId);
  if (!business) throw new Error("Business not found.");
  const eligible = await isTrialEligible(db, existing, business.email);

  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + getTrialDaysForNewSubscription(now) * 24 * 60 * 60 * 1000);
  const grantNewTrial = !alreadyEntitled && eligible;

  // Every field left out below is preserved as-is by `upsertSubscription`'s
  // COALESCE-based partial-patch update (see that function's own comment)
  // — no need to thread `existing?.X` through fields this function has no
  // opinion about, like a previously-linked Stripe customer/subscription id.
  const result = await subscriptionsRepo.upsertSubscription(db, session.businessId, {
    planId,
    status: alreadyEntitled ? existing.status : grantNewTrial ? "trialing" : (existing?.status ?? "incomplete"),
    trialStartedAt: grantNewTrial ? now.toISOString() : existing?.trialStartedAt,
    trialEndsAt: grantNewTrial ? trialEndsAt.toISOString() : existing?.trialEndsAt,
    trialUsedAt: grantNewTrial ? now.toISOString() : undefined,
  });
  // Same ledger every trial path records to — see `isTrialEligible`'s own
  // comment on why consistency here matters.
  if (grantNewTrial) await recordTrialGrant(db, business.email, session.businessId);
  return result;
}

/**
 * The REAL production signup path for a new trial (TallyVis V2 Phase 3,
 * 2026-12) — called from INSIDE the same database transaction that
 * creates the business itself (`services/auth.ts`'s `signUp` and
 * `services/googleAuth.ts`'s `createAccountFromGoogle`), so a business
 * can never exist without also having its trial decision made
 * atomically: either both commit together, or neither does. Takes a raw
 * `businessId`/`email` rather than an `AuthSession` deliberately — no
 * session exists yet at this point in signup.
 *
 * Eligibility is checked against the DELETION-RESISTANT `trial_grants`
 * ledger (keyed by normalized email, see
 * `repositories/trialGrants.ts`'s own comment for exactly why this
 * exists and not just `subscriptions.trial_used_at`), not against
 * `subscriptions` at all — a brand-new business has no subscription row
 * yet regardless. An email that has already claimed a trial before
 * (including via a now-deleted business) gets a real account created
 * but NO trialing subscription row — under `entitlements.ts`'s
 * `no_record` state, that business has no product access until it
 * subscribes for real, which is the deliberate consequence here, not a
 * bug.
 *
 * Defaults every new trial to the `"growth"` plan — the brief's own
 * "primary recommended plan" — purely as what the business is TRIALING;
 * it is free to choose any plan (or none) when/if it actually converts
 * to paid, and nothing here creates any Stripe object or charges
 * anything.
 */
export async function startTrialForNewBusiness(db: Queryable, businessId: string, email: string): Promise<void> {
  const alreadyUsed = await hasEmailAlreadyUsedTrial(db, email);
  if (alreadyUsed) return;

  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + getTrialDaysForNewSubscription(now) * 24 * 60 * 60 * 1000);
  const defaultTrialPlan: PlanId = "growth";

  await subscriptionsRepo.upsertSubscription(db, businessId, {
    planId: defaultTrialPlan,
    status: "trialing",
    trialStartedAt: now.toISOString(),
    trialEndsAt: trialEndsAt.toISOString(),
    trialUsedAt: now.toISOString(),
  });
  await recordTrialGrant(db, email, businessId);
}

export async function listBillingCharges(db: Queryable, session: AuthSession): Promise<BillingCharge[]> {
  return billingChargesRepo.listBillingCharges(db, session.businessId);
}

export function billingConfigured(): boolean {
  return isBillingConfigured();
}

/**
 * Creates a real Stripe Checkout session for this business's chosen plan —
 * the ONE production onboarding path (see this file's `startTrial`
 * comment). Only reachable when Stripe is actually configured
 * (`STRIPE_SECRET_KEY` AND that plan's `STRIPE_PRICE_*` env var both set);
 * throws a `BillingProviderError` categorized `"not-configured"`
 * otherwise, which the UI renders as an honest message rather than a
 * button that fails silently.
 *
 * Reuses this business's existing Stripe Customer (`billingCustomerId`)
 * when one is already on file — from a previous checkout, however it
 * completed — rather than letting Stripe mint a new Customer on every
 * attempt; only a business's very first checkout falls back to
 * `customer_email`. The session id is stored on the subscription row
 * immediately (so a webhook can later resolve which business a completed
 * checkout belongs to via `metadata.businessId` as well); the
 * subscription's `status` itself is left exactly as it was
 * (`upsertSubscription`'s partial-patch semantics don't apply to `status`,
 * which is always required, so it's passed through explicitly as
 * `existing?.status ?? "incomplete"`) — this function alone never marks a
 * business as trialing/active. Only a verified webhook does that (see
 * `billingWebhooks.ts`, and docs/decisions/0018 for the bug this fixes:
 * `checkout.session.completed` used to hardcode "active" even when Stripe
 * actually started a trial).
 */
/**
 * Trial-abuse hardening (2026-10 — see
 * docs/decisions/0034-trial-eligibility.md): whether this business may
 * still be granted a free trial. Deliberately NOT inferred from current
 * subscription status (a `canceled`/`expired` status, or no subscription
 * row at all after account history, says nothing about whether a trial
 * was ever actually granted) — `subscription.trialUsedAt` is one signal,
 * but NOT the only one.
 *
 * TallyVis V2 Phase 4 (2026-12) closes a residual gap flagged in
 * docs/decisions/0049: a business whose subscription row was never
 * created (because `startTrialForNewBusiness` found this exact email in
 * `trial_grants` already and deliberately granted nothing — see that
 * function's own comment) would reach THIS check with `subscription`
 * `undefined`, and the OLD version of this function (checking only
 * `subscription?.trialUsedAt`) would incorrectly call that "genuinely
 * eligible," letting a delete-and-resignup-with-the-same-email business
 * through to a second trial here even though the no-card path had
 * already correctly refused it. This function is now the ONE place
 * every trial path (the DB-only `startTrial` below, and
 * `createCheckoutSessionForPlan`'s now-removed Stripe-trial grant — see
 * that function's own comment on why it no longer grants a
 * `trialDays` at all) consults, and it now ALSO consults the same
 * `trial_grants` ledger `startTrialForNewBusiness` does, by email —
 * the single authoritative source for "has this email ever claimed a
 * trial," independent of whatever happened to the subscription/business
 * row that originally claimed it.
 */
export async function isTrialEligible(db: Queryable, subscription: Subscription | undefined, email: string): Promise<boolean> {
  if (subscription?.trialUsedAt) return false;
  return !(await hasEmailAlreadyUsedTrial(db, email));
}

export async function createCheckoutSessionForPlan(
  db: Queryable,
  session: AuthSession,
  planId: string,
  urls: { successUrl: string; cancelUrl: string },
  interval: string = "month",
): Promise<{ url: string }> {
  const plan = getPlan(planId);
  if (!plan) throw new Error(`Unknown plan "${planId}".`);
  if (!isBillingInterval(interval)) throw new Error(`Unknown billing interval "${interval}".`);

  // Registered synchronously, before the first `await` below — see this
  // file's own comment on `inFlightCheckouts` for why: `getBusinessById`
  // is a real network round trip against Postgres (unlike the SQLite-era
  // synchronous lookup this guard was originally written against), so a
  // guard registered AFTER it would leave a real race window where two
  // near-simultaneous calls could both pass the (not-yet-registered) guard
  // before either finishes its own lookup — defeating the guard's entire
  // purpose. Registering it here, before anything async happens, restores
  // the "whichever call was actually invoked first wins" guarantee
  // regardless of how the two calls' subsequent database round trips
  // happen to interleave.
  beginCheckout(session.businessId);
  try {
    const business = await getBusinessById(db, session.businessId);
    if (!business) throw new Error("Business not found.");

    const priceId = resolveStripePriceId(plan.id, interval);
    const existingBeforeReconcile = await subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);
    // Self-heal a locally-"incomplete" row before deciding whether to
    // block or allow — otherwise a business whose webhook was merely
    // delayed (not lost) would see the unhelpful "already have a
    // subscription" refusal below with no way to ever get past it apart
    // from waiting, even though Stripe's own state is already known and
    // fetchable. See `reconcileSubscriptionFromStripe`'s own comment for
    // why this is safe to call here specifically (a deliberate, rare,
    // user-initiated action) but not from the entitlement gate.
    const existing = existingBeforeReconcile
      ? await reconcileSubscriptionFromStripe(db, existingBeforeReconcile)
      : existingBeforeReconcile;

    // Refuse to start a SECOND real Stripe subscription for a business
    // that already has a real Stripe Customer on file, unless its
    // previous subscription has actually ended (Stripe confirmed
    // "canceled"/"expired" — never inferred from a merely-stale-looking
    // local status, since "incomplete" can legitimately mean "a webhook
    // just hasn't caught up yet" rather than "nothing real exists").
    // Found during a real production incident (2026-09): re-running
    // Checkout for a business that was already subscribed created a
    // brand-new Stripe Customer + Subscription every time (Checkout
    // mode "subscription" has no built-in "one active subscription per
    // customer" limit), leaving multiple parallel real subscriptions
    // that would each try to bill independently once their trials
    // ended. Changing plans while already subscribed must go through
    // the Stripe Customer Portal (`createBillingPortalSession`), which
    // updates the SAME subscription's price instead of creating a new
    // one — see `applyStripeSubscription` in billingWebhooks.ts for how
    // a portal-driven price switch is already reconciled back to this
    // business's own `planId`.
    if (existing?.billingCustomerId && existing.status !== "canceled" && existing.status !== "expired") {
      throw new Error(
        "You already have a subscription on file. Use “Manage billing” to change your plan instead of starting a new checkout.",
      );
    }

    // TallyVis V2 Phase 4 (2026-12) — this Checkout session NEVER grants
    // a second, card-required Stripe trial anymore (see `isTrialEligible`'s
    // own comment for the gap that made this the right call): the no-card
    // DB trial granted automatically at signup is now the one and only
    // trial mechanism, so billing always starts immediately on a real
    // Checkout regardless of this business's trial history. The
    // `wasEligible` check below still matters for one thing ONLY: if this
    // business somehow reaches a real Checkout having never had its
    // `trialUsedAt` stamped at all (the defense-in-depth case, not the
    // expected path), this still permanently closes that window so it
    // can never be (ab)used again later — it just never translates into
    // an actual Stripe `trialDays` grant.
    const wasEligible = await isTrialEligible(db, existing, business.email);
    const now = new Date().toISOString();

    const result = await providerCreateCheckoutSession({
      mode: "subscription",
      priceId,
      customerId: existing?.billingCustomerId,
      customerEmail: existing?.billingCustomerId ? undefined : business.email,
      trialDays: undefined,
      successUrl: urls.successUrl,
      cancelUrl: urls.cancelUrl,
      metadata: { businessId: session.businessId, planId: plan.id },
      idempotencyKey: checkoutIdempotencyKey("subscription", session.businessId, existing?.updatedAt ?? "new"),
    });

    if (wasEligible && !existing?.trialUsedAt) await recordTrialGrant(db, business.email, session.businessId);

    await subscriptionsRepo.upsertSubscription(db, session.businessId, {
      planId: plan.id,
      status: existing?.status ?? "incomplete",
      providerCheckoutSessionId: result.id,
      // Stamped ONLY the first time this business's trial eligibility is
      // actually consumed (this call's own `wasEligible` check) —
      // omitted (never explicitly cleared) on every other call, so once
      // set it can never be unset. Stamped here, synchronously with
      // Stripe confirming the session was created, rather than waiting
      // on the webhook — this is the one place eligibility is decided,
      // so recording the consequence must not depend on a webhook that
      // could be delayed or lost. No Stripe `trialDays` is ever granted
      // as a RESULT of this (see this function's own comment above) —
      // this is purely closing the eligibility window for good.
      trialUsedAt: wasEligible ? now : undefined,
      // Best-effort immediately, from what THIS checkout actually
      // requested — real confirmation (and the source of truth once it
      // lands) is `billingWebhooks.ts`'s `applyStripeSubscription` reading
      // the real Price object straight off Stripe's own
      // `customer.subscription.*` events, which will overwrite this once
      // the webhook arrives. Written here too so MRR/plan-price display
      // is correct even in the gap before that first webhook lands.
      currentPriceCents: priceCentsFor(plan, interval),
      billingInterval: interval,
    });

    return { url: result.url };
  } finally {
    endCheckout(session.businessId);
  }
}

/**
 * Creates a real Stripe Checkout session, in `payment` mode, for the
 * optional one-time professional installation fee — entirely separate
 * from the recurring subscription (see
 * docs/decisions/0018-stripe-v1-hardening.md). Reuses (rather than
 * duplicating) a `pending` charge from an earlier abandoned attempt;
 * refuses to start a new one once this business's installation charge has
 * already been resolved (`paid` or `waived`) so a business can't
 * accidentally pay twice or re-litigate a founder-waived fee.
 */
export async function createInstallationCheckoutSession(
  db: Queryable,
  session: AuthSession,
  urls: { successUrl: string; cancelUrl: string },
): Promise<{ url: string }> {
  // Registered synchronously, before the first `await` below — see
  // `createCheckoutSessionForPlan`'s identical comment above for why.
  beginCheckout(session.businessId);
  try {
    const business = await getBusinessById(db, session.businessId);
    if (!business) throw new Error("Business not found.");

    const existingCharge = await billingChargesRepo.getBillingChargeByKind(
      db,
      session.businessId,
      PROFESSIONAL_INSTALLATION_FEE.kind,
    );
    if (existingCharge && existingCharge.status !== "pending") {
      throw new Error("Installation has already been resolved for this business.");
    }
    const charge =
      existingCharge ??
      (await billingChargesRepo.createBillingCharge(db, session.businessId, {
        kind: PROFESSIONAL_INSTALLATION_FEE.kind,
        amountCents: PROFESSIONAL_INSTALLATION_FEE.amountCents,
        currency: PROFESSIONAL_INSTALLATION_FEE.currency,
      }));

    const existingSubscription = await subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);

    const result = await providerCreateCheckoutSession({
      mode: "payment",
      priceId: resolveInstallationPriceId(),
      customerId: existingSubscription?.billingCustomerId,
      customerEmail: existingSubscription?.billingCustomerId ? undefined : business.email,
      successUrl: urls.successUrl,
      cancelUrl: urls.cancelUrl,
      // `kind` lets the webhook tell a subscription checkout apart from an
      // installation checkout without depending on Stripe's `mode` field;
      // `billingChargeId` is the trusted, unguessable reference the webhook
      // uses to find and update the exact right charge — never trusting a
      // client-suppliable businessId/amount at that point either.
      metadata: { businessId: session.businessId, billingChargeId: charge.id, kind: PROFESSIONAL_INSTALLATION_FEE.kind },
      idempotencyKey: checkoutIdempotencyKey("installation", session.businessId, charge.updatedAt),
    });

    return { url: result.url };
  } finally {
    endCheckout(session.businessId);
  }
}

/**
 * Records that a business chose to install the estimator itself, at no
 * cost — never creates a Stripe charge of any kind (see
 * docs/decisions/0018: "do not create fake $0 Stripe payments unless
 * there is a concrete reason"). Recorded as an immediately-`waived`,
 * $0 `billing_charges` row purely so the dashboard has one durable place
 * to show "you chose self-install" and doesn't re-prompt — refuses if this
 * business's installation choice has already been resolved either way.
 */
export async function chooseSelfInstall(db: Queryable, session: AuthSession): Promise<BillingCharge> {
  const existing = await billingChargesRepo.getBillingChargeByKind(db, session.businessId, PROFESSIONAL_INSTALLATION_FEE.kind);
  if (existing) {
    throw new Error("Installation has already been resolved for this business.");
  }
  return billingChargesRepo.createBillingCharge(db, session.businessId, {
    kind: PROFESSIONAL_INSTALLATION_FEE.kind,
    amountCents: 0,
    currency: PROFESSIONAL_INSTALLATION_FEE.currency,
    status: "waived",
  });
}

/**
 * Creates a Stripe Customer Portal session so a business can manage its
 * own billing (update card, view invoices, cancel, switch plans) —
 * Stripe-hosted, no custom UI (see docs/decisions/0018). Requires a real
 * Stripe Customer to already exist, which only happens once this business
 * has gone through Checkout at least once; there's deliberately no
 * fallback that creates a bare Customer just to open the portal, since a
 * business with no billing history has nothing to manage yet.
 */
export async function createBillingPortalSession(
  db: Queryable,
  session: AuthSession,
  returnUrl: string,
): Promise<{ url: string }> {
  const subscription = await subscriptionsRepo.getSubscriptionByBusinessId(db, session.businessId);
  if (!subscription?.billingCustomerId) {
    throw new Error("No billing account yet — start checkout before managing billing.");
  }
  const result = await providerCreatePortalSession({ customerId: subscription.billingCustomerId, returnUrl });
  return { url: result.url };
}
