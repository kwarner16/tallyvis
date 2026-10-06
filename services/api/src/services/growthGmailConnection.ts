import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import * as credentialsRepo from "../repositories/growthSendingAccountCredentials";
import type { GrowthSendingAccountCredential } from "../repositories/growthSendingAccountCredentials";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import * as auditRepo from "../repositories/growthAuditLog";
import { encryptGrowthCredential, decryptGrowthCredential } from "../growthProviders/credentialEncryption";
import { refreshGmailAccessToken, GROWTH_GMAIL_SCOPES } from "../growthProviders/googleOAuthClient";
import { GrowthProviderError } from "../growthProviders/types";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md). Owns the
 * Gmail OAuth credential lifecycle for a sending account — connect
 * (called from the `/api/growth/gmail-oauth/callback` route, which has
 * already exchanged the code and confirmed the connected Gmail
 * account's email matches), get-a-valid-access-token (refreshing when
 * the cached one is expired/missing), and disconnect.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export interface ConnectGrowthGmailAccountInput {
  sendingAccountId: string;
  refreshToken: string;
  connectedGoogleEmail: string;
  connectedByUserId: string;
}

/**
 * Not admin-gated by a session parameter — called directly from the
 * OAuth callback route, which is itself gated by `requireAdminContext()`
 * before the flow is even started (`/api/growth/gmail-oauth/start`).
 * Refuses the connection outright if the Gmail account that actually
 * authorized access doesn't match the sending account's own configured
 * email — the one check that prevents a sending account ever ending up
 * silently authorized as the wrong inbox.
 */
export async function connectGrowthGmailAccount(db: Queryable, input: ConnectGrowthGmailAccountInput): Promise<GrowthSendingAccountCredential> {
  const account = await sendersRepo.getGrowthSendingAccountById(db, input.sendingAccountId);
  if (!account) throw new Error(`Sending account "${input.sendingAccountId}" not found.`);
  if (account.email.toLowerCase() !== input.connectedGoogleEmail.toLowerCase()) {
    throw new Error(
      `The Google account you authorized (${input.connectedGoogleEmail}) does not match this sending account's configured address (${account.email}). Connect using the ${account.email} Google account instead.`,
    );
  }

  const credential = await credentialsRepo.upsertGrowthSendingAccountCredential(db, {
    sendingAccountId: input.sendingAccountId,
    provider: "gmail",
    encryptedRefreshToken: encryptGrowthCredential(input.refreshToken),
    scopes: GROWTH_GMAIL_SCOPES,
    connectedGoogleEmail: input.connectedGoogleEmail,
    connectedByUserId: input.connectedByUserId,
  });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: input.connectedByUserId,
    targetType: "sending_account",
    targetId: input.sendingAccountId,
    details: { action: "gmail_connected", connectedGoogleEmail: input.connectedGoogleEmail },
  });
  return credential;
}

export async function disconnectGrowthGmailAccountAdmin(db: Queryable, session: AuthSession, sendingAccountId: string): Promise<void> {
  await requireAdmin(db, session);
  await credentialsRepo.revokeGrowthSendingAccountCredential(db, sendingAccountId);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "sending_account",
    targetId: sendingAccountId,
    details: { action: "gmail_disconnected" },
  });
}

export async function getGrowthGmailConnectionAdmin(db: Queryable, session: AuthSession, sendingAccountId: string): Promise<GrowthSendingAccountCredential | undefined> {
  await requireAdmin(db, session);
  return credentialsRepo.getGrowthSendingAccountCredential(db, sendingAccountId);
}

const ACCESS_TOKEN_REFRESH_SKEW_MS = 2 * 60_000;

/**
 * Internal — returns a currently-valid access token for a sending
 * account, refreshing from the encrypted refresh token when the cached
 * access token is missing/expired (with a 2-minute safety skew). Used
 * by both the outbound-sending and reply-detection Gmail providers;
 * never admin-gated itself (it has no session-facing surface — it's an
 * internal pipeline credential lookup, same posture as
 * `growthEligibility.ts`'s own internal reads).
 */
export async function getValidGmailAccessToken(db: Queryable, sendingAccountId: string): Promise<{ accessToken: string; connectedGoogleEmail: string }> {
  const credential = await credentialsRepo.getGrowthSendingAccountCredential(db, sendingAccountId);
  if (!credential) {
    throw new GrowthProviderError(`Sending account "${sendingAccountId}" has no connected Gmail account. Connect it from Senders before it can send or be polled for replies.`, "not-configured");
  }

  const now = Date.now();
  if (credential.encryptedAccessToken && credential.accessTokenExpiresAt && new Date(credential.accessTokenExpiresAt).getTime() - ACCESS_TOKEN_REFRESH_SKEW_MS > now) {
    return { accessToken: decryptGrowthCredential(credential.encryptedAccessToken), connectedGoogleEmail: credential.connectedGoogleEmail };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new GrowthProviderError("GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET are not configured — cannot refresh a Gmail access token.", "not-configured");
  }

  const refreshToken = decryptGrowthCredential(credential.encryptedRefreshToken);
  const refreshed = await refreshGmailAccessToken(clientId, clientSecret, refreshToken);
  const expiresAt = new Date(now + refreshed.expiresInSeconds * 1000).toISOString();
  await credentialsRepo.cacheGrowthAccessToken(db, sendingAccountId, encryptGrowthCredential(refreshed.accessToken), expiresAt);
  return { accessToken: refreshed.accessToken, connectedGoogleEmail: credential.connectedGoogleEmail };
}
