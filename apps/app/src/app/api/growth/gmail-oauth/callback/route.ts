import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  getDb,
  exchangeGmailCodeForTokens,
  getGmailProfileEmail,
  connectGrowthGmailAccount,
} from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { APP_URL } from "@/lib/urls";
import {
  GROWTH_GMAIL_OAUTH_ACCOUNT_COOKIE,
  GROWTH_GMAIL_OAUTH_STATE_COOKIE,
  GROWTH_GMAIL_OAUTH_VERIFIER_COOKIE,
} from "@/lib/constants";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). Completes
 * the flow `/api/growth/gmail-oauth/start` began. Admin-only. Exchanges
 * the code for real access/refresh tokens (offline access — unlike the
 * sign-in flow's ID-token-only exchange), confirms via Gmail's own
 * `users.getProfile` which account actually authorized access, and
 * only then hands off to `connectGrowthGmailAccount` — which itself
 * refuses the connection if that confirmed email doesn't match the
 * sending account's configured address.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const { session } = await requireAdminContext();
  const store = await cookies();
  const url = new URL(request.url);

  const clearTransientCookies = () => {
    store.delete(GROWTH_GMAIL_OAUTH_STATE_COOKIE);
    store.delete(GROWTH_GMAIL_OAUTH_VERIFIER_COOKIE);
    store.delete(GROWTH_GMAIL_OAUTH_ACCOUNT_COOKIE);
  };

  const googleError = url.searchParams.get("error");
  if (googleError) {
    console.warn(`Growth Engine Gmail OAuth: callback received error=${googleError} from Google.`);
    clearTransientCookies();
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=google_denied`);
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const expectedState = store.get(GROWTH_GMAIL_OAUTH_STATE_COOKIE)?.value;
  const codeVerifier = store.get(GROWTH_GMAIL_OAUTH_VERIFIER_COOKIE)?.value;
  const sendingAccountId = store.get(GROWTH_GMAIL_OAUTH_ACCOUNT_COOKIE)?.value;
  clearTransientCookies();

  if (!code || !returnedState || !expectedState || !codeVerifier || !sendingAccountId || returnedState !== expectedState) {
    console.warn("Growth Engine Gmail OAuth: callback rejected -- missing/expired cookies or a state mismatch.");
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=invalid_request`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=google_not_configured`);
  }

  try {
    const tokens = await exchangeGmailCodeForTokens({
      clientId,
      clientSecret,
      code,
      redirectUri: `${APP_URL}/api/growth/gmail-oauth/callback`,
      codeVerifier,
    });
    if (!tokens.refreshToken) {
      // Google only issues a refresh token on first consent for this
      // client+account+scope combination unless re-prompted --
      // `buildGmailAuthorizationUrl` always sends prompt=consent to
      // force this, so getting here means something unusual happened.
      return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=no_refresh_token`);
    }

    const connectedEmail = await getGmailProfileEmail(tokens.accessToken);
    await connectGrowthGmailAccount(getDb(), {
      sendingAccountId,
      refreshToken: tokens.refreshToken,
      connectedGoogleEmail: connectedEmail,
      connectedByUserId: session.userId,
    });

    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?connected=${encodeURIComponent(connectedEmail)}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not connect this Gmail account.";
    console.error("Growth Engine Gmail OAuth callback failed:", err);
    return NextResponse.redirect(`${APP_URL}/admin/growth/senders?error=${encodeURIComponent(message)}`);
  }
}
