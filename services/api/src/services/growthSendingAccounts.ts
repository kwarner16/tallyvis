import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import type { GrowthSendingAccount } from "../repositories/growthSendingAccounts";
import * as deliverabilityRepo from "../repositories/growthDeliverability";
import type { GrowthDeliverabilityCheck } from "../repositories/growthDeliverability";
import * as auditRepo from "../repositories/growthAuditLog";

export type { GrowthSendingAccount } from "../repositories/growthSendingAccounts";
export type { GrowthDeliverabilityCheck } from "../repositories/growthDeliverability";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). Spec section 7 — a
 * sending account's email/domain must be configured as its own thing,
 * never inherited from transactional email (adjustment #7); this
 * service warns, loudly, if an admin tries to register an account whose
 * domain matches TallyVis's own transactional `EMAIL_FROM_ADDRESS`.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

function domainOf(email: string): string {
  return email.split("@")[1]?.toLowerCase() ?? "";
}

export interface CreateGrowthSendingAccountAdminInput {
  provider: string;
  displayName: string;
  email: string;
  purpose?: string;
  dailyLimit?: number;
}

export async function createGrowthSendingAccountAdmin(
  db: Queryable,
  session: AuthSession,
  input: CreateGrowthSendingAccountAdminInput,
): Promise<GrowthSendingAccount> {
  await requireAdmin(db, session);
  const transactionalFrom = process.env.EMAIL_FROM_ADDRESS;
  if (transactionalFrom && domainOf(transactionalFrom) === domainOf(input.email)) {
    throw new Error(
      `"${input.email}" shares a domain with TallyVis's transactional EMAIL_FROM_ADDRESS. Growth Engine sending identity must stay on its own domain, separate from transactional email (see ADR 0044 adjustment #7).`,
    );
  }
  const account = await sendersRepo.createGrowthSendingAccount(db, input);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "sending_account",
    targetId: account.id,
    details: { action: "created", email: account.email },
  });
  return account;
}

export async function listGrowthSendingAccountsAdmin(db: Queryable, session: AuthSession): Promise<GrowthSendingAccount[]> {
  await requireAdmin(db, session);
  return sendersRepo.listGrowthSendingAccounts(db);
}

export interface UpdateGrowthSendingAccountAdminInput {
  enabled?: boolean;
  outboundEnabled?: boolean;
  dailyLimit?: number;
  purpose?: string;
}

export async function updateGrowthSendingAccountAdmin(
  db: Queryable,
  session: AuthSession,
  id: string,
  input: UpdateGrowthSendingAccountAdminInput,
): Promise<GrowthSendingAccount> {
  await requireAdmin(db, session);
  const updated = await sendersRepo.updateGrowthSendingAccount(db, id, input);
  if (!updated) throw new Error(`Sending account "${id}" not found.`);
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "sending_account",
    targetId: id,
    details: input as Record<string, unknown>,
  });
  return updated;
}

export interface RecordGrowthDeliverabilityCheckAdminInput {
  sendingAccountId: string;
  spfStatus: "unknown" | "pass" | "fail";
  dkimStatus: "unknown" | "pass" | "fail";
  dmarcStatus: "unknown" | "pass" | "fail";
  fromDomainAligned: boolean;
  bounceRate?: number;
  complaintRate?: number;
  unsubscribeRate?: number;
  deliveryRate?: number;
  notes?: string;
}

/**
 * Admin-RECORDED, never auto-claimed (spec section 9: "Do not claim DNS/
 * authentication is configured unless it has actually been verified.").
 * This stores what Kyle says he checked manually (e.g. via his DNS
 * provider's dashboard or an external mail-tester) -- there is no live
 * SPF/DKIM/DMARC verification call in this phase.
 */
export async function recordGrowthDeliverabilityCheckAdmin(
  db: Queryable,
  session: AuthSession,
  input: RecordGrowthDeliverabilityCheckAdminInput,
): Promise<GrowthDeliverabilityCheck> {
  await requireAdmin(db, session);
  const check = await deliverabilityRepo.recordGrowthDeliverabilityCheck(db, { ...input, checkedByUserId: session.userId });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "sending_setting_changed",
    actorUserId: session.userId,
    targetType: "deliverability_check",
    targetId: check.id,
    details: { sendingAccountId: input.sendingAccountId },
  });
  return check;
}

export async function getLatestGrowthDeliverabilityCheckAdmin(db: Queryable, session: AuthSession, sendingAccountId: string): Promise<GrowthDeliverabilityCheck | undefined> {
  await requireAdmin(db, session);
  return deliverabilityRepo.getLatestGrowthDeliverabilityCheck(db, sendingAccountId);
}
