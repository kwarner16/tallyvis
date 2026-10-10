import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import type { GrowthSuppressionReason } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as suppressionRepo from "../repositories/growthSuppression";
import type { GrowthSuppressionEntry } from "../repositories/growthSuppression";
import * as auditRepo from "../repositories/growthAuditLog";

export type { GrowthSuppressionEntry } from "../repositories/growthSuppression";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). Suppression overrides
 * every campaign/sending account (spec section 16) — this is one of the
 * checks `growthEligibility.ts`'s single gate consults; nothing else in
 * the codebase is allowed to bypass it.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export interface AddGrowthSuppressionAdminInput {
  email?: string;
  domain?: string;
  reason: GrowthSuppressionReason;
}

export async function addGrowthSuppressionAdmin(db: Queryable, session: AuthSession, input: AddGrowthSuppressionAdminInput): Promise<GrowthSuppressionEntry> {
  await requireAdmin(db, session);
  if (!input.email && !input.domain) throw new Error("Provide an email or a domain to suppress.");
  const entry = await suppressionRepo.addGrowthSuppressionEntry(db, {
    email: input.email?.trim().toLowerCase(),
    domain: input.domain?.trim().toLowerCase(),
    reason: input.reason,
    source: "manual",
  });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_suppressed",
    actorUserId: session.userId,
    targetType: "suppression",
    targetId: entry.id,
    details: { email: entry.email, domain: entry.domain, reason: entry.reason },
  });
  return entry;
}

export async function listGrowthSuppressionAdmin(db: Queryable, session: AuthSession): Promise<GrowthSuppressionEntry[]> {
  await requireAdmin(db, session);
  return suppressionRepo.listGrowthSuppressionEntries(db);
}

/** Checks both the single address AND its domain — used internally by growthEligibility.ts, not admin-gated itself (an internal pipeline check, not a cross-tenant data read). */
export async function isAddressOrDomainSuppressed(db: Queryable, normalizedEmail: string): Promise<boolean> {
  if (await suppressionRepo.isEmailSuppressed(db, normalizedEmail)) return true;
  const domain = normalizedEmail.split("@")[1];
  if (domain && (await suppressionRepo.isDomainSuppressed(db, domain))) return true;
  return false;
}

export async function suppressAfterBounceOrUnsubscribe(
  db: Queryable,
  email: string,
  reason: GrowthSuppressionReason,
  source: string,
): Promise<void> {
  await suppressionRepo.addGrowthSuppressionEntry(db, { email: email.trim().toLowerCase(), reason, source });
  await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "suppressed", targetType: "lead_contact", details: { email, reason, source } });
}
