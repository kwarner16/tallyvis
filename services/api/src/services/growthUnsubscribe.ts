import { randomBytes, createHash } from "node:crypto";
import type { Queryable } from "../db/pg/client";
import * as touchesRepo from "../repositories/growthTouches";
import * as leadsRepo from "../repositories/growthLeads";
import * as auditRepo from "../repositories/growthAuditLog";
import { suppressAfterBounceOrUnsubscribe } from "./growthSuppression";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). Every outbound
 * campaign email carries a real, working unsubscribe link (spec section
 * 17). Token generation/hashing mirrors `services/passwordReset.ts`'s
 * `randomBytes(32).toString("base64url")` + `sha256` hash-at-rest
 * pattern exactly, but the hash is stored PER TOUCH (not per lead) so
 * every historically-sent email keeps a permanently valid link without
 * ever needing to recover a raw token after the fact (see the migration
 * column's own comment).
 *
 * Unlike `sendQuoteEmail` (which takes an injected `buildQuoteUrl`
 * callback from its request-scoped apps/app caller), the email body
 * here is generated entirely inside a background job with no per-request
 * caller to inject a URL builder — so this is the one deliberate,
 * narrow place `services/api` reads its own base-URL env var
 * (`GROWTH_APP_BASE_URL`, falling back to `NEXT_PUBLIC_APP_URL`) rather
 * than taking it as a parameter.
 */

function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function resolveAppBaseUrl(): string {
  return process.env.GROWTH_APP_BASE_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
}

/**
 * Pure (no DB) — generates a fresh token BEFORE a touch row exists, so
 * its hash can be included directly in the same INSERT
 * (`createGrowthTouchIfAbsent`'s `unsubscribeTokenHash`) and its link
 * text appended to the email body before that insert, with no
 * generate-then-update-body round trip.
 */
export function createGrowthUnsubscribeToken(): { url: string; hash: string } {
  const token = generateToken();
  return { url: `${resolveAppBaseUrl()}/growth-unsubscribe/${token}`, hash: hashToken(token) };
}

export interface UnsubscribeResult {
  alreadyUnsubscribed: boolean;
}

/**
 * The public, non-admin handler behind `/growth-unsubscribe/[token]`.
 * Idempotent — visiting the same link twice is a no-op the second time,
 * never an error, and never re-contactable afterward (spec section 17:
 * "do not delete suppression records in a way that could accidentally
 * allow re-contact").
 */
export async function handleGrowthUnsubscribeToken(db: Queryable, rawToken: string): Promise<UnsubscribeResult> {
  const tokenHash = hashToken(rawToken);
  const touch = await touchesRepo.findGrowthTouchByUnsubscribeTokenHash(db, tokenHash);
  if (!touch) throw new Error("This unsubscribe link is invalid or has expired.");

  const lead = await leadsRepo.getGrowthLeadById(db, touch.leadId);
  if (!lead) throw new Error("This unsubscribe link is invalid or has expired.");
  if (lead.status === "unsubscribed") return { alreadyUnsubscribed: true };

  await leadsRepo.setGrowthLeadStatus(db, lead.id, "unsubscribed");
  await touchesRepo.cancelAllPendingGrowthTouchesForLead(db, lead.id, "Unsubscribed via link.");
  if (lead.primaryContactEmail) {
    await suppressAfterBounceOrUnsubscribe(db, lead.primaryContactEmail, "unsubscribe", "unsubscribe-link");
  }
  await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "suppressed", targetType: "growth_lead", targetId: lead.id, details: { reason: "unsubscribe_link" } });
  return { alreadyUnsubscribed: false };
}
