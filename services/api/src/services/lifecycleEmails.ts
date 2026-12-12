import type { Business } from "@tallyvis/types";
import type { Queryable } from "../db/pg/client";
import { sendEmail } from "../notifications";
import {
  hasLifecycleEmailBeenSent,
  recordLifecycleEmailSent,
  listBusinessesEligibleForOnboardingReminder,
  listBusinessesEligibleForTrialReminder,
  type EligibleBusinessRow,
} from "../repositories/lifecycleEmailSends";

/**
 * TallyVis V2 Phase 4 (2026-12) — minimal, durable lifecycle messaging,
 * built on the EXISTING `sendEmail`/`EmailProvider` abstraction
 * (docs/decisions/0016) — no new provider, no new infrastructure.
 * Idempotency is `lifecycle_email_sends`' own `UNIQUE(business_id,
 * kind)` constraint (see that repository file's own comment), not a
 * scheduler: this file has no concept of "scheduled for later," only
 * "eligible right now" (re-evaluated fresh on every cron run) and
 * "already sent, ever." A reminder that's become irrelevant (onboarding
 * finished, trial converted to paid) simply stops matching its own
 * eligibility query — there is nothing to explicitly cancel.
 *
 * Real sending is never activated here — this reads through the exact
 * same `EMAIL_PROVIDER` configuration every other email in this app
 * already does (defaults to the dev-console provider, which never sends
 * a real email — see `providers/dev.ts`).
 */

const BRAND_COLOR = "#387B59";

/**
 * `NEXT_PUBLIC_APP_URL` is public, non-secret config (the dashboard's own
 * origin — it's literally embedded in every page the browser loads
 * anyway) — reading it directly here, rather than threading a
 * `dashboardUrl` parameter through `signUp`/`createAccountFromGoogle`/
 * the onboarding confirmation path (already six-plus parameters deep),
 * is the same judgment call `billing/index.ts` already makes for
 * `STRIPE_SECRET_KEY` and `notifications/index.ts` for `EMAIL_PROVIDER`:
 * one file reads its own config directly rather than every caller
 * plumbing it through.
 */
function resolveDashboardUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3001";
}

function buildSimpleEmailHtml(headline: string, bodyHtml: string, ctaUrl?: string, ctaLabel?: string): string {
  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background-color:#F7F8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F7F8F5;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background-color:#FFFFFF;border-radius:16px;overflow:hidden;max-width:480px;width:100%;">
        <tr><td style="padding:32px 32px 0 32px;">
          <p style="margin:0;font-size:18px;font-weight:700;color:#172B23;">Tallyvis</p>
        </td></tr>
        <tr><td style="padding:24px 32px 0 32px;">
          <p style="margin:0 0 12px 0;font-size:17px;font-weight:600;color:#172B23;">${headline}</p>
          <div style="margin:0;font-size:15px;line-height:1.6;color:#52635B;">${bodyHtml}</div>
        </td></tr>
        ${
          ctaUrl && ctaLabel
            ? `<tr><td style="padding:20px 32px 0 32px;" align="left">
          <a href="${ctaUrl}" style="display:inline-block;background-color:${BRAND_COLOR};color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">${ctaLabel}</a>
        </td></tr>`
            : ""
        }
        <tr><td style="padding:24px 32px 32px 32px;">
          <p style="margin:0;font-size:12px;color:#9AA69C;">Tallyvis — AI-assisted estimating for service businesses.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

interface LifecycleTemplate {
  subject: string;
  headline: string;
  bodyText: string;
  bodyHtml: string;
  ctaUrl?: string;
  ctaLabel?: string;
}

function buildTemplate(
  kind: string,
  business: Pick<Business, "name">,
  dashboardUrl: string,
  planName?: string,
): LifecycleTemplate {
  const setupUrl = `${dashboardUrl}/setup`;
  const billingUrl = `${dashboardUrl}/billing`;

  switch (kind) {
    case "welcome":
      return {
        subject: "Welcome to Tallyvis — let's get your estimator set up",
        headline: `Welcome, ${business.name}.`,
        bodyText: `Your 30-day free trial has started — no card needed. Finish a short setup (about five minutes) to get your estimator live: ${setupUrl}`,
        bodyHtml: `Your 30-day free trial has started — no card needed. Finish a short setup (about five minutes) to get your estimator live.`,
        ctaUrl: setupUrl,
        ctaLabel: "Finish setup",
      };
    case "onboarding-reminder-24h":
      return {
        subject: "Finish setting up your Tallyvis estimator",
        headline: "Your estimator isn't live yet.",
        bodyText: `It only takes about five minutes to finish setup and publish your estimator: ${setupUrl}`,
        bodyHtml: `It only takes about five minutes to finish setup and publish your estimator.`,
        ctaUrl: setupUrl,
        ctaLabel: "Continue setup",
      };
    case "subscription-confirmation":
      return {
        subject: `You're subscribed to Tallyvis${planName ? ` ${planName}` : ""}`,
        headline: "Thanks for subscribing.",
        bodyText: `Your ${planName ?? ""} subscription is confirmed. Manage it anytime from billing: ${billingUrl}`,
        bodyHtml: `Your${planName ? ` ${planName}` : ""} subscription is confirmed. Manage it anytime from billing.`,
        ctaUrl: billingUrl,
        ctaLabel: "View billing",
      };
    case "estimator-published":
      return {
        subject: "Your Tallyvis estimator is live",
        headline: "Your estimator is live.",
        bodyText: `Share your hosted link or add it to your website whenever you're ready: ${dashboardUrl}/website`,
        bodyHtml: `Share your hosted link or add it to your website whenever you're ready.`,
        ctaUrl: `${dashboardUrl}/website`,
        ctaLabel: "Install on my website",
      };
    case "onboarding-reminder-72h":
      return {
        subject: "Your Tallyvis estimator is still waiting to go live",
        headline: "Still want an estimator on your website?",
        bodyText: `Pick up right where you left off — your progress is saved: ${setupUrl}`,
        bodyHtml: `Pick up right where you left off — your progress is saved.`,
        ctaUrl: setupUrl,
        ctaLabel: "Continue setup",
      };
    case "trial-ending-7d":
      return {
        subject: "Your Tallyvis trial ends in 7 days",
        headline: "7 days left in your trial.",
        bodyText: `Choose a plan whenever you're ready to keep using Tallyvis — no automatic charge, nothing happens unless you subscribe: ${billingUrl}`,
        bodyHtml: `Choose a plan whenever you're ready to keep using Tallyvis — no automatic charge, nothing happens unless you subscribe.`,
        ctaUrl: billingUrl,
        ctaLabel: "View plans",
      };
    case "trial-ending-1d":
      return {
        subject: "Your Tallyvis trial ends tomorrow",
        headline: "1 day left in your trial.",
        bodyText: `Choose a plan to keep creating quotes without interruption — your data and dashboard access are never deleted either way: ${billingUrl}`,
        bodyHtml: `Choose a plan to keep creating quotes without interruption — your data and dashboard access are never deleted either way.`,
        ctaUrl: billingUrl,
        ctaLabel: "View plans",
      };
    case "trial-expired":
      return {
        subject: "Your Tallyvis trial has ended",
        headline: "Your trial has ended.",
        bodyText: `Your data and dashboard login are safe. Choose a plan to keep creating new quotes: ${billingUrl}`,
        bodyHtml: `Your data and dashboard login are safe. Choose a plan to keep creating new quotes.`,
        ctaUrl: billingUrl,
        ctaLabel: "Choose a plan",
      };
    default:
      throw new Error(`Unknown lifecycle email kind "${kind}".`);
  }
}

async function sendLifecycleEmail(
  db: Queryable,
  business: Pick<Business, "id" | "name" | "email">,
  kind: string,
  dashboardUrl: string,
  planName?: string,
): Promise<boolean> {
  if (await hasLifecycleEmailBeenSent(db, business.id, kind)) return false;
  const template = buildTemplate(kind, business, dashboardUrl, planName);
  try {
    await sendEmail(
      {
        to: business.email,
        subject: template.subject,
        text: template.bodyText,
        html: buildSimpleEmailHtml(template.headline, template.bodyHtml, template.ctaUrl, template.ctaLabel),
      },
      `lifecycle-${kind}`,
    );
  } catch (err) {
    console.error(`sendLifecycleEmail: failed to send "${kind}" to business ${business.id}:`, err);
    return false; // never recorded — a transient failure gets a fresh attempt next sweep, see the repository's own comment
  }
  await recordLifecycleEmailSent(db, business.id, kind);
  return true;
}

/**
 * Fire-and-forget, called directly from `services/auth.ts`'s `signUp`
 * and `services/googleAuth.ts`'s `createAccountFromGoogle` — the exact
 * same "only after the transaction has committed, never mistaken for
 * signup failure" placement as `notifyAdminOfNewSignup`'s existing call
 * sites, which this mirrors.
 */
export function sendWelcomeEmail(
  db: Queryable,
  business: Pick<Business, "id" | "name" | "email">,
): { finished: Promise<void> } {
  const finished = sendLifecycleEmail(db, business, "welcome", resolveDashboardUrl()).then(
    () => {},
    (err: unknown) => {
      console.error("sendWelcomeEmail: background send failed:", err);
    },
  );
  return { finished };
}

/**
 * Called from `confirmOnboardingStageForSession` the moment the
 * "published" stage is first confirmed — see that function's own
 * comment for why this is a one-shot, best-effort, never-blocking call.
 */
/**
 * Called from `services/billingWebhooks.ts`'s `checkout.session.completed`
 * handler, which already knows the real `planId` from Stripe metadata —
 * `planName` is resolved there so this file never needs to depend on
 * `@tallyvis/config`'s plan lookup itself. Same once-ever idempotency as
 * every other kind here; a business that cancels and later resubscribes
 * does not get a second one — a reasonable simplification for this
 * phase's "minimal" lifecycle messaging, not a deliberate product
 * decision to suppress it forever.
 */
export function sendSubscriptionConfirmationEmail(
  db: Queryable,
  business: Pick<Business, "id" | "name" | "email">,
  planName: string,
): { finished: Promise<void> } {
  const finished = sendLifecycleEmail(db, business, "subscription-confirmation", resolveDashboardUrl(), planName).then(
    () => {},
    (err: unknown) => {
      console.error("sendSubscriptionConfirmationEmail: background send failed:", err);
    },
  );
  return { finished };
}

export function sendEstimatorPublishedEmail(
  db: Queryable,
  business: Pick<Business, "id" | "name" | "email">,
): { finished: Promise<void> } {
  const finished = sendLifecycleEmail(db, business, "estimator-published", resolveDashboardUrl()).then(
    () => {},
    (err: unknown) => {
      console.error("sendEstimatorPublishedEmail: background send failed:", err);
    },
  );
  return { finished };
}

export interface LifecycleSweepResult {
  kind: string;
  eligible: number;
  sent: number;
}

const ONBOARDING_REMINDER_24H_HOURS = 24;
const ONBOARDING_REMINDER_72H_HOURS = 72;
const TRIAL_REMINDER_7D_DAYS = 7;
const TRIAL_REMINDER_1D_DAYS = 1;

async function sweepOnboardingReminder(
  db: Queryable,
  kind: string,
  olderThanHours: number,
  dashboardUrl: string,
  now: Date,
): Promise<LifecycleSweepResult> {
  const threshold = new Date(now.getTime() - olderThanHours * 60 * 60 * 1000).toISOString();
  const eligible = await listBusinessesEligibleForOnboardingReminder(db, kind, threshold);
  return runSends(db, kind, eligible, dashboardUrl);
}

async function sweepTrialReminder(
  db: Queryable,
  kind: string,
  withinDays: number,
  dashboardUrl: string,
  now: Date,
): Promise<LifecycleSweepResult> {
  const threshold = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000).toISOString();
  const eligible = await listBusinessesEligibleForTrialReminder(db, kind, threshold);
  return runSends(db, kind, eligible, dashboardUrl);
}

async function sweepTrialExpired(db: Queryable, dashboardUrl: string, now: Date): Promise<LifecycleSweepResult> {
  const eligible = await listBusinessesEligibleForTrialReminder(db, "trial-expired", now.toISOString());
  return runSends(db, "trial-expired", eligible, dashboardUrl);
}

async function runSends(
  db: Queryable,
  kind: string,
  eligible: EligibleBusinessRow[],
  dashboardUrl: string,
): Promise<LifecycleSweepResult> {
  let sent = 0;
  for (const business of eligible) {
    if (await sendLifecycleEmail(db, business, kind, dashboardUrl)) sent++;
  }
  return { kind, eligible: eligible.length, sent };
}

/**
 * The one cron entry point (`apps/app`'s `/api/cron/lifecycle-emails`
 * route calls this) — runs every reminder kind's eligibility sweep in
 * sequence, each independently fault-isolated (one kind's send failures
 * never prevent the next kind's sweep from running).
 */
export async function runLifecycleEmailSweep(db: Queryable): Promise<LifecycleSweepResult[]> {
  const dashboardUrl = resolveDashboardUrl();
  const now = new Date();
  const results: LifecycleSweepResult[] = [];
  const sweeps: Array<() => Promise<LifecycleSweepResult>> = [
    () => sweepOnboardingReminder(db, "onboarding-reminder-24h", ONBOARDING_REMINDER_24H_HOURS, dashboardUrl, now),
    () => sweepOnboardingReminder(db, "onboarding-reminder-72h", ONBOARDING_REMINDER_72H_HOURS, dashboardUrl, now),
    () => sweepTrialReminder(db, "trial-ending-7d", TRIAL_REMINDER_7D_DAYS, dashboardUrl, now),
    () => sweepTrialReminder(db, "trial-ending-1d", TRIAL_REMINDER_1D_DAYS, dashboardUrl, now),
    () => sweepTrialExpired(db, dashboardUrl, now),
  ];
  for (const sweep of sweeps) {
    try {
      results.push(await sweep());
    } catch (err) {
      console.error("runLifecycleEmailSweep: a sweep failed:", err);
    }
  }
  return results;
}
