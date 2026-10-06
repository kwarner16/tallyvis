import type { Queryable } from "../db/pg/client";
import * as leadsRepo from "../repositories/growthLeads";
import * as auditRepo from "../repositories/growthAuditLog";
import { normalizeGrowthEmail } from "./growthLeadContacts";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md, adjustment #25/V1
 * scope note). Automatic attribution is by normalized EMAIL MATCH only —
 * when a business signs up, check for a not-yet-converted sales lead
 * whose primary contact email matches the new owner's email, and if
 * found, atomically link it. No click-tracking/UTM/cookie infrastructure
 * is built for this (unlike the richer creator-referral slug+cookie
 * system) — that remains explicitly deferred; see the ADR.
 *
 * Not admin-gated — this is an internal hook called directly from
 * `services/auth.ts`'s `signUp`, never reachable from a client input.
 */
export async function attributeGrowthLeadOnBusinessSignup(db: Queryable, businessId: string, ownerEmail: string): Promise<void> {
  const normalized = normalizeGrowthEmail(ownerEmail);
  if (!normalized) return;
  const lead = await leadsRepo.findGrowthLeadByPrimaryNormalizedEmail(db, normalized);
  if (!lead || lead.leadType !== "sales" || lead.convertedBusinessId || lead.convertedCreatorId) return;

  const linked = await leadsRepo.markGrowthLeadConvertedToBusiness(db, lead.id, businessId);
  if (linked) {
    await auditRepo.recordGrowthAuditLogEntry(db, {
      eventType: "converted",
      targetType: "growth_lead",
      targetId: lead.id,
      details: { businessId, method: "email_match" },
    });
  }
}
