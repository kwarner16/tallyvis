import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { generatePkcePair, generateRandomToken, buildGmailAuthorizationUrl } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { APP_URL } from "@/lib/urls";
import {
  GROWTH_GMAIL_OAUTH_ACCOUNT_COOKIE,
  GROWTH_GMAIL_OAUTH_STATE_COOKIE,
  GROWTH_GMAIL_OAUTH_VERIFIER_COOKIE,
  GOOGLE_OAUTH_COOKIE_MAX_AGE_SECONDS,
} from "@/lib/constants";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md). Admin-only
 * (unlike `/api/auth/google/start`, which is public — this always
 * starts from an already-authenticated admin page for one specific
 * sending account). Mirrors that route's state/PKCE cookie dance, but
 * requests offline access to Gmail-send/read scopes instead of a plain
 * sign-in, and additionally carries WHICH sending account this
 * connection attempt is for.
 */
export async function GET(request: Request): Promise<NextResponse> {
  await requireAdminContext();

  const url = new URL(request.url);
  const sendingAccountId = url.searchParams.get("sendingAccountId");
  if (!sendingAccountId) {
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=missing_sending_account`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=google_not_configured`);
  }

  const state = generateRandomToken();
  const { codeVerifier, codeChallenge } = generatePkcePair();

  const store = await cookies();
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: GOOGLE_OAUTH_COOKIE_MAX_AGE_SECONDS,
  };
  store.set(GROWTH_GMAIL_OAUTH_STATE_COOKIE, state, cookieOptions);
  store.set(GROWTH_GMAIL_OAUTH_VERIFIER_COOKIE, codeVerifier, cookieOptions);
  store.set(GROWTH_GMAIL_OAUTH_ACCOUNT_COOKIE, sendingAccountId, cookieOptions);

  const authorizationUrl = buildGmailAuthorizationUrl({
    clientId,
    redirectUri: `${APP_URL}/api/growth/gmail-oauth/callback`,
    state,
    codeChallenge,
  });

  return NextResponse.redirect(authorizationUrl);
}
