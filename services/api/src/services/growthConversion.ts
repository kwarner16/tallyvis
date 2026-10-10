import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import * as leadsRepo from "../repositories/growthLeads";
import type { GrowthLead } from "../repositories/growthLeads";
import * as auditRepo from "../repositories/growthAuditLog";
import { getBusinessById } from "../repositories/businesses";
import { createCreatorAdmin, type CreateCreatorInput, type Creator } from "./creators";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md, adjustment #9).
 * Creator and sales conversion stay on separate, existing domain models
 * — Growth Engine never creates a `Business`/`Customer`/`Subscription`
 * row itself (a sales lead only ever links to a business created
 * through the existing signup flow); a creator lead reuses
 * `createCreatorAdmin` completely unchanged, the exact same transactional
 * "convert-and-link-atomically" pattern as
 * `convertProspectToCreatorAdmin` in `services/creatorProspects.ts`.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

/** Manual admin linking when email-match auto-attribution (growthAttribution.ts) didn't apply — e.g. the business signed up with a different email than the one the lead was contacted at. */
export async function linkGrowthLeadToExistingBusinessAdmin(db: Queryable, session: AuthSession, leadId: string, businessId: string): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) throw new Error(`Lead "${leadId}" not found.`);
  if (lead.leadType !== "sales") throw new Error("Only sales leads can be linked to a Business.");
  const business = await getBusinessById(db, businessId);
  if (!business) throw new Error(`Business "${businessId}" not found.`);

  const linked = await leadsRepo.markGrowthLeadConvertedToBusiness(db, leadId, businessId);
  if (!linked) throw new Error("This lead has already been converted.");
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "converted",
    actorUserId: session.userId,
    targetType: "growth_lead",
    targetId: leadId,
    details: { businessId, method: "manual" },
  });
  return linked;
}

export interface ConvertGrowthLeadToCreatorInput {
  slug: string;
  name?: string;
  email: string;
  platform?: string;
  profileUrl?: string;
  notes?: string;
}

/**
 * The one safe, explicit link from a creator LEAD to a real `creators`
 * row — reuses `createCreatorAdmin` entirely unchanged. Wrapped in a
 * single transaction with the conditional `markGrowthLeadConvertedToCreator`
 * update: if a concurrent double-submit loses the race, the whole
 * transaction (including the just-created creator row) rolls back.
 */
export async function convertGrowthLeadToCreatorAdmin(db: Queryable, session: AuthSession, leadId: string, input: ConvertGrowthLeadToCreatorInput): Promise<Creator> {
  await requireAdmin(db, session);

  return db.transaction(async (tx) => {
    const lead = await leadsRepo.getGrowthLeadById(tx, leadId);
    if (!lead) throw new Error(`Lead "${leadId}" not found.`);
    if (lead.leadType !== "creator") throw new Error("Only creator leads can be converted to a Founding Creator.");
    if (lead.convertedCreatorId || lead.convertedBusinessId) throw new Error("This lead has already been converted.");

    const createInput: CreateCreatorInput = {
      slug: input.slug,
      name: input.name?.trim() || lead.companyName || lead.contactName || "Unnamed Creator",
      email: input.email,
      platform: input.platform,
      profileUrl: input.profileUrl ?? lead.website,
      notes: input.notes ?? `Converted from Growth Engine lead "${lead.id}".`,
    };

    const creator = await createCreatorAdmin(tx, session, createInput);
    const linked = await leadsRepo.markGrowthLeadConvertedToCreator(tx, leadId, creator.id);
    if (!linked) throw new Error("This lead has already been converted.");

    await auditRepo.recordGrowthAuditLogEntry(tx, {
      eventType: "converted",
      actorUserId: session.userId,
      targetType: "growth_lead",
      targetId: leadId,
      details: { creatorId: creator.id, method: "manual" },
    });
    return creator;
  });
}
