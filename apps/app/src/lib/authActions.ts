"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import {
  getDb,
  logIn,
  logOut,
  requestPasswordReset,
  resetPassword,
  signUp,
  SESSION_COOKIE_NAME,
} from "@tallyvis/api";
import type { PendingAcquisitionAttribution } from "@tallyvis/api";
import { isPlanId, isBillingInterval } from "@tallyvis/config";
import { APP_URL, buildAdminBusinessUrl } from "./urls";
import { INTENDED_PLAN_COOKIE_NAME, INTENDED_INTERVAL_COOKIE_NAME } from "./constants";
import { REFERRAL_COOKIE_NAME, decodeReferralCookieValue } from "./referralCookie";

/**
 * Reads the `tva_*` hidden fields the signup form carries (see
 * signup/page.tsx's own comment) into the shape `signUp()` expects.
 * `undefined` when every field is blank — e.g. a visitor who reached
 * `/signup` without ever touching apps/web — so `signUp()`/
 * `attributeAcquisition` can cleanly fall back to "direct" rather than
 * receiving an object of empty strings. Every value is still fully
 * untrusted, visitor-controlled input at this point; `attributeAcquisition`
 * (services/api) is what actually sanitizes/bounds it before persisting.
 */
function readPendingAcquisition(formData: FormData): PendingAcquisitionAttribution | undefined {
  const field = (name: string) => String(formData.get(name) ?? "").trim() || undefined;
  const pending: PendingAcquisitionAttribution = {
    utmSource: field("tva_utm_source"),
    utmMedium: field("tva_utm_medium"),
    utmCampaign: field("tva_utm_campaign"),
    utmContent: field("tva_utm_content"),
    utmTerm: field("tva_utm_term"),
    referrerHost: field("tva_referrer_host"),
    landingPath: field("tva_landing_path"),
    firstTouchAt: field("tva_first_touch_at"),
  };
  return Object.values(pending).some((value) => value !== undefined) ? pending : undefined;
}

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // matches services/api's session TTL

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export interface AuthActionState {
  error?: string;
}

export async function signUpAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  try {
    // TallyVis Founding Creator Program (see
    // docs/decisions/0040-creator-affiliate-program.md) — an existing
    // referral attribution cookie, if any, is read here and handed to
    // `signUp`, which independently re-validates it and persists
    // attribution only after the business row actually commits. Reading
    // it does not consume/clear it: a failed signup attempt (e.g. a
    // duplicate email) leaves the cookie intact for a retry.
    const referralCookie = decodeReferralCookieValue((await cookies()).get(REFERRAL_COOKIE_NAME)?.value);
    const pendingAcquisition = readPendingAcquisition(formData);

    const { token } = await signUp(
      getDb(),
      {
        businessName: String(formData.get("businessName") ?? ""),
        ownerEmail: String(formData.get("ownerEmail") ?? ""),
        password: String(formData.get("password") ?? ""),
      },
      buildAdminBusinessUrl,
      (finished) => after(() => finished),
      referralCookie,
      pendingAcquisition,
    );
    await setSessionCookie(token);

    const plan = String(formData.get("plan") ?? "");
    if (isPlanId(plan)) {
      const store = await cookies();
      store.set(INTENDED_PLAN_COOKIE_NAME, plan, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60, // just long enough to reach the onboarding prompt this same session
      });

      // Same carry-through as the plan cookie above, for the monthly/annual
      // toggle chosen alongside it on the marketing site's pricing
      // section — only set when a plan was also recognized, since an
      // interval with no plan has nothing to preselect.
      const interval = String(formData.get("interval") ?? "");
      if (isBillingInterval(interval)) {
        store.set(INTENDED_INTERVAL_COOKIE_NAME, interval, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60,
        });
      }
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create your account." };
  }
  // TallyVis V2 Phase 4 — a brand-new business lands directly in the
  // guided setup wizard, not the bare dashboard, per the brief's own
  // "After registration, guide the customer through a concise onboarding
  // experience" instruction. Nothing here is a hard gate: the wizard
  // itself (`OnboardingWizard.tsx`) lets a business leave for the rest of
  // the dashboard at any point and resume later.
  redirect("/dashboard/setup");
}

/**
 * Only ever honors a same-origin, dashboard- or admin-relative path —
 * never an absolute URL or protocol-relative one (`//evil.example`) — so a
 * `?redirect=` query param on the public `/login` page can never be turned
 * into an open redirect. Anything that doesn't match is silently ignored in
 * favor of the generic dashboard home. `/admin` is allowed here purely so
 * an admin deep link (e.g. `/admin/businesses/<id>`) survives an
 * intervening sign-in the same way a dashboard deep link already does —
 * this does NOT grant admin access: a non-admin session redirected here
 * still gets bounced to `/dashboard` by `requireAdminContext()`
 * the moment that page actually runs. See
 * docs/decisions/0035-admin-dashboard.md.
 */
function sanitizeDashboardRedirect(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string" || value.startsWith("//")) {
    return undefined;
  }
  if (!value.startsWith("/dashboard") && !value.startsWith("/admin")) {
    return undefined;
  }
  return value;
}

export async function logInAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const redirectTo = sanitizeDashboardRedirect(formData.get("redirect"));
  try {
    const { token } = await logIn(getDb(), {
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
    });
    await setSessionCookie(token);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not log in." };
  }
  redirect(redirectTo ?? "/dashboard");
}

export async function logOutAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  await logOut(getDb(), token);
  store.delete(SESSION_COOKIE_NAME);
  redirect("/login");
}

/**
 * Phase 14 — password recovery (see
 * docs/decisions/0016-onboarding-billing-embed.md). Always resolves the
 * same way regardless of whether the email belongs to a real account —
 * `requestPasswordReset` itself never reveals that, and this action must
 * not either. The success state shown to the user is generic on purpose.
 */
export async function requestPasswordResetAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState & { submitted?: boolean }> {
  const email = String(formData.get("email") ?? "");
  const { finished } = await requestPasswordReset(getDb(), email, (token) => `${APP_URL}/reset-password?token=${token}`);
  // Keeps the function alive long enough for the email send to actually
  // complete without making the browser wait for it — see
  // requestPasswordReset's own comment for the production bug this fixes
  // (Vercel can freeze the process right after the response is sent,
  // which silently drops a truly fire-and-forget promise).
  after(() => finished);
  return { submitted: true };
}

export async function resetPasswordAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (password !== confirmPassword) {
    return { error: "Passwords don't match." };
  }

  try {
    await resetPassword(getDb(), token, password);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not reset your password." };
  }
  redirect("/login?reset=success");
}
