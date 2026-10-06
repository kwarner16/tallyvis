import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { GrowthProviderError } from "./types";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md). AES-256-GCM
 * at rest for the one genuinely sensitive new secret this phase
 * introduces — a Gmail OAuth refresh token, which can send real email
 * as the connected inbox for as long as it's valid. `GROWTH_OAUTH_
 * ENCRYPTION_KEY` is read in exactly this one file; nothing else in
 * the codebase touches it. Ciphertext is stored as
 * `<iv>:<authTag>:<ciphertext>`, each base64url, so a single TEXT
 * column holds everything `decryptGrowthCredential` needs.
 */

function resolveKey(): Buffer {
  const raw = process.env.GROWTH_OAUTH_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new GrowthProviderError(
      "GROWTH_OAUTH_ENCRYPTION_KEY is not set — cannot store or read Growth Engine OAuth credentials. Generate one with `openssl rand -base64 32` and set it before connecting any Gmail sending account.",
      "not-configured",
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new GrowthProviderError("GROWTH_OAUTH_ENCRYPTION_KEY must decode to exactly 32 bytes (a base64-encoded 256-bit key).", "not-configured");
  }
  return key;
}

export function encryptGrowthCredential(plaintext: string): string {
  const key = resolveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}:${authTag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptGrowthCredential(stored: string): string {
  const key = resolveKey();
  const parts = stored.split(":");
  if (parts.length !== 3) {
    throw new GrowthProviderError("Stored Growth Engine credential is malformed.", "provider-error");
  }
  const [ivPart, authTagPart, ciphertextPart] = parts as [string, string, string];
  const iv = Buffer.from(ivPart, "base64url");
  const authTag = Buffer.from(authTagPart, "base64url");
  const ciphertext = Buffer.from(ciphertextPart, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new GrowthProviderError("Could not decrypt a stored Growth Engine credential — it may have been encrypted with a different GROWTH_OAUTH_ENCRYPTION_KEY.", "provider-error");
  }
}
