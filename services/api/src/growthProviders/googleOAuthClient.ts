import { GrowthProviderError } from "./types";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). A deliberately
 * SEPARATE, parallel OAuth client from `auth/googleOAuth.ts` — that file
 * is the security-critical sign-in path (`openid email` scope only, ID
 * token only, no refresh token ever persisted) and is NOT touched by
 * this phase. This file requests offline access to two Gmail scopes
 * instead, and persists a refresh token (encrypted — see
 * `credentialEncryption.ts`). Reuses the same `fetch`-based token-
 * endpoint call shape, not the same code, so a bug or future change in
 * one can never silently affect the other.
 *
 * Scopes requested, and why each is the minimum needed:
 *  - `gmail.send`: the only permission needed to send outreach as the
 *    connected inbox.
 *  - `gmail.readonly`: reply/bounce detection only ever READS the
 *    inbox (list/get threads and messages) — never `gmail.modify`,
 *    which would also allow marking read/adding labels/deleting. This
 *    app has no need for any of that.
 */

export const GROWTH_GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

/** Same `GMAIL_API_BASE_URL` override seam as outboundSending.ts/growthGmailReplies.ts — see that file's own comment. */
function resolveGmailApiBase(): string {
  return process.env.GMAIL_API_BASE_URL?.trim() || "https://gmail.googleapis.com";
}

export interface BuildGmailAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export function buildGmailAuthorizationUrl(input: BuildGmailAuthorizationUrlInput): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GROWTH_GMAIL_SCOPES.join(" "),
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
    access_type: "offline",
    // Forces Google to re-issue a refresh token even if this browser
    // already granted these scopes before — without this, a repeat
    // connect attempt can silently come back with no refresh_token at
    // all (Google only issues one on the FIRST consent for a given
    // client+account+scope set unless re-prompted).
    prompt: "consent",
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export interface ExchangeGmailCodeInput {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}

export interface GmailTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
  scope: string;
}

export async function exchangeGmailCodeForTokens(input: ExchangeGmailCodeInput): Promise<GmailTokenResult> {
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: input.clientId,
        client_secret: input.clientSecret,
        code: input.code,
        redirect_uri: input.redirectUri,
        grant_type: "authorization_code",
        code_verifier: input.codeVerifier,
      }).toString(),
    });
  } catch {
    throw new GrowthProviderError("Could not reach Google to complete the Gmail connection.", "provider-error");
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(`Growth Engine Gmail OAuth token exchange failed (status ${response.status}): ${body}`);
    throw new GrowthProviderError("Google rejected the Gmail connection attempt.", "provider-error");
  }

  const body = (await response.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!body.access_token) {
    throw new GrowthProviderError("Google did not return an access token for the Gmail connection.", "provider-error");
  }
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresInSeconds: body.expires_in ?? 3600, scope: body.scope ?? "" };
}

export async function refreshGmailAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<{ accessToken: string; expiresInSeconds: number }> {
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }).toString(),
    });
  } catch {
    throw new GrowthProviderError("Could not reach Google to refresh the Gmail connection.", "provider-error");
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(`Growth Engine Gmail OAuth token refresh failed (status ${response.status}): ${body}`);
    throw new GrowthProviderError("Google rejected refreshing the Gmail connection -- it may have been revoked and needs to be reconnected.", "not-configured");
  }

  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) {
    throw new GrowthProviderError("Google did not return a refreshed access token.", "provider-error");
  }
  return { accessToken: body.access_token, expiresInSeconds: body.expires_in ?? 3600 };
}

/** Confirms WHICH Gmail account an access token actually belongs to — called right after connecting, so a sending account can never silently end up authorized as the wrong inbox. */
export async function getGmailProfileEmail(accessToken: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${resolveGmailApiBase()}/gmail/v1/users/me/profile`, { headers: { Authorization: `Bearer ${accessToken}` } });
  } catch {
    throw new GrowthProviderError("Could not reach Gmail to confirm the connected account.", "provider-error");
  }
  if (!response.ok) {
    throw new GrowthProviderError("Gmail rejected the request to confirm the connected account.", "provider-error");
  }
  const body = (await response.json()) as { emailAddress?: string };
  if (!body.emailAddress) {
    throw new GrowthProviderError("Gmail did not return the connected account's email address.", "provider-error");
  }
  return body.emailAddress.toLowerCase();
}
