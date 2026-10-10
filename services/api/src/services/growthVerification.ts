import type { Queryable } from "../db/pg/client";
import * as leadsRepo from "../repositories/growthLeads";
import * as verificationsRepo from "../repositories/growthEmailVerifications";
import * as auditRepo from "../repositories/growthAuditLog";
import { verifyEmailAddress } from "../growthProviders/emailVerification";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). The `verify_email`
 * job handler — caches the result so the same address is never
 * re-verified needlessly (spec section 5). An "invalid" result moves the
 * lead to the non-contactable `invalid_email` status immediately;
 * "risky"/"unknown" leave the lead's status untouched but still block
 * sending (enforced centrally in `growthEligibility.ts`, not here).
 */

export async function verifyGrowthLeadEmail(db: Queryable, leadId: string): Promise<void> {
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead?.primaryNormalizedEmail) return;

  const cached = await verificationsRepo.getGrowthEmailVerification(db, lead.primaryNormalizedEmail);
  if (cached) return;

  const { result, provider } = await verifyEmailAddress(lead.primaryContactEmail ?? lead.primaryNormalizedEmail);
  await verificationsRepo.upsertGrowthEmailVerification(db, lead.primaryNormalizedEmail, result, provider);
  await auditRepo.recordGrowthAuditLogEntry(db, { eventType: "contact_verified", targetType: "growth_lead", targetId: leadId, details: { result, provider } });

  if (result === "invalid") {
    await leadsRepo.setGrowthLeadStatus(db, leadId, "invalid_email");
  }
}
