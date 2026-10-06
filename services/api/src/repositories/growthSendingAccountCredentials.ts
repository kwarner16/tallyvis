import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md). One row per
 * sending account that has completed the Gmail OAuth connect flow.
 * Token VALUES here are always encrypted ciphertext
 * (`growthProviders/credentialEncryption.ts` owns encrypt/decrypt) —
 * this file never sees or handles a plaintext token; it's a plain
 * repository over whatever string it's given.
 */

export interface GrowthSendingAccountCredential {
  id: string;
  sendingAccountId: string;
  provider: string;
  encryptedRefreshToken: string;
  encryptedAccessToken?: string;
  accessTokenExpiresAt?: string;
  scopes: string[];
  connectedGoogleEmail: string;
  connectedByUserId?: string;
  connectedAt: string;
  revokedAt?: string;
}

interface GrowthSendingAccountCredentialRow {
  id: string;
  sending_account_id: string;
  provider: string;
  encrypted_refresh_token: string;
  encrypted_access_token: string | null;
  access_token_expires_at: string | null;
  scopes_json: string;
  connected_google_email: string;
  connected_by_user_id: string | null;
  connected_at: string;
  revoked_at: string | null;
}

function toCredential(row: GrowthSendingAccountCredentialRow): GrowthSendingAccountCredential {
  return {
    id: row.id,
    sendingAccountId: row.sending_account_id,
    provider: row.provider,
    encryptedRefreshToken: row.encrypted_refresh_token,
    encryptedAccessToken: row.encrypted_access_token ?? undefined,
    accessTokenExpiresAt: row.access_token_expires_at ?? undefined,
    scopes: JSON.parse(row.scopes_json) as string[],
    connectedGoogleEmail: row.connected_google_email,
    connectedByUserId: row.connected_by_user_id ?? undefined,
    connectedAt: row.connected_at,
    revokedAt: row.revoked_at ?? undefined,
  };
}

export interface UpsertGrowthSendingAccountCredentialInput {
  sendingAccountId: string;
  provider: string;
  encryptedRefreshToken: string;
  scopes: string[];
  connectedGoogleEmail: string;
  connectedByUserId: string;
}

/** One credential per sending account — reconnecting (e.g. after a revoke) replaces the row rather than accumulating history, matching how a single real inbox connection works. */
export async function upsertGrowthSendingAccountCredential(db: Queryable, input: UpsertGrowthSendingAccountCredentialInput): Promise<GrowthSendingAccountCredential> {
  const id = makeId("growthsendercred");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_sending_account_credentials
       (id, sending_account_id, provider, encrypted_refresh_token, scopes_json, connected_google_email, connected_by_user_id, connected_at, revoked_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $8, $8)
     ON CONFLICT (sending_account_id) DO UPDATE SET
       provider = $3, encrypted_refresh_token = $4, encrypted_access_token = NULL, access_token_expires_at = NULL,
       scopes_json = $5, connected_google_email = $6, connected_by_user_id = $7, connected_at = $8, revoked_at = NULL, updated_at = $8`,
    [id, input.sendingAccountId, input.provider, input.encryptedRefreshToken, JSON.stringify(input.scopes), input.connectedGoogleEmail, input.connectedByUserId, now],
  );
  const credential = await getGrowthSendingAccountCredential(db, input.sendingAccountId);
  return credential!;
}

export async function getGrowthSendingAccountCredential(db: Queryable, sendingAccountId: string): Promise<GrowthSendingAccountCredential | undefined> {
  const result = await db.query<GrowthSendingAccountCredentialRow>(
    `SELECT * FROM growth_sending_account_credentials WHERE sending_account_id = $1 AND revoked_at IS NULL`,
    [sendingAccountId],
  );
  const row = result.rows[0];
  return row ? toCredential(row) : undefined;
}

export async function cacheGrowthAccessToken(db: Queryable, sendingAccountId: string, encryptedAccessToken: string, expiresAt: string): Promise<void> {
  await db.query(`UPDATE growth_sending_account_credentials SET encrypted_access_token = $1, access_token_expires_at = $2, updated_at = $3 WHERE sending_account_id = $4`, [
    encryptedAccessToken,
    expiresAt,
    new Date().toISOString(),
    sendingAccountId,
  ]);
}

export async function revokeGrowthSendingAccountCredential(db: Queryable, sendingAccountId: string): Promise<void> {
  await db.query(`UPDATE growth_sending_account_credentials SET revoked_at = $1, updated_at = $1 WHERE sending_account_id = $2`, [
    new Date().toISOString(),
    sendingAccountId,
  ]);
}

export async function listGrowthSendingAccountCredentials(db: Queryable): Promise<GrowthSendingAccountCredential[]> {
  const result = await db.query<GrowthSendingAccountCredentialRow>(`SELECT * FROM growth_sending_account_credentials WHERE revoked_at IS NULL`);
  return result.rows.map(toCredential);
}
