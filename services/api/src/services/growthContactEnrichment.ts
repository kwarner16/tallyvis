import type { Queryable } from "../db/pg/client";
import { hunterDomainSearch, type HunterContact } from "../growthProviders/hunterClient";
import { GrowthProviderError } from "../growthProviders/types";
import { addGrowthLeadContact } from "./growthLeadContacts";
import * as leadsRepo from "../repositories/growthLeads";
import * as auditRepo from "../repositories/growthAuditLog";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md, spec section
 * 2 — "Contact discovery"). Called from `growthLeads.ts`'s
 * `autoQualifyGrowthLead`, immediately before scoring, for any sales
 * lead that still has no primary contact. Uses ONLY Hunter's own
 * returned `position`/`type` fields to pick a contact — never guesses
 * an address, never fabricates a name. If nothing suitable comes back,
 * the lead is left exactly as it was (no contact, no fabricated one) —
 * it will simply score low on `relevantEmail`/`identifiableContact`
 * and most likely land in `manual_review` or `rejected`.
 */

/**
 * Priority order per spec: owner/founder > president > general
 * manager > relevant operations/sales decision maker > a legitimate
 * general business contact. Matched against Hunter's free-text
 * `position` field (case-insensitive substring) — the lower the
 * returned rank number, the higher the priority. Hunter's `type:
 * "generic"` (info@/office@-style addresses with no named position)
 * is the explicit tier-5 fallback.
 */
function contactPriorityRank(contact: HunterContact): number {
  const position = (contact.position ?? "").toLowerCase();
  if (/\b(owner|founder|co-founder)\b/.test(position)) return 1;
  if (/\bpresident\b/.test(position)) return 2;
  if (/\b(general manager|gm|operations manager|ops manager)\b/.test(position)) return 3;
  if (/\b(sales|business development|marketing)\b/.test(position) || contact.department === "sales") return 4;
  if (contact.type === "generic") return 5;
  return 6; // Some other named position Hunter found -- still a real person, just outside the named priority tiers.
}

function pickBestContact(contacts: HunterContact[]): HunterContact | undefined {
  if (contacts.length === 0) return undefined;
  return [...contacts].sort((a, b) => {
    const rankDiff = contactPriorityRank(a) - contactPriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    return (b.confidence ?? 0) - (a.confidence ?? 0);
  })[0];
}

export async function enrichGrowthLeadContactFromHunter(db: Queryable, leadId: string): Promise<void> {
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead || lead.leadType !== "sales" || lead.primaryNormalizedEmail || !lead.domain) return;

  let contacts: HunterContact[];
  try {
    contacts = await hunterDomainSearch(lead.domain, 10);
  } catch (err) {
    if (err instanceof GrowthProviderError && err.category === "not-configured") return; // Hunter not configured -- silently leave the lead without a contact, same as no provider at all.
    console.error(`Growth Engine contact enrichment: Hunter Domain Search failed for lead "${leadId}":`, err);
    return; // Never let an enrichment failure block qualification from proceeding.
  }

  const best = pickBestContact(contacts);
  if (!best) return;

  await addGrowthLeadContact(db, { leadId, email: best.email, isPrimary: true, source: "hunter" });

  const facts = [...lead.personalizationFacts];
  const updatedEnrichment = {
    ...lead.enrichment,
    hunterContact: { position: best.position, seniority: best.seniority, department: best.department, type: best.type, confidence: best.confidence },
  };
  // Evidence-grounded qualification (see
  // docs/decisions/0048-growth-engine-evidence-grounded-qualification.md):
  // `identifiableContact` requires "an actual named person... from
  // reliable evidence/provider data" -- Hunter's own `first_name`/
  // `last_name` fields on a NAMED (non-generic) contact are exactly
  // that, and nothing previously ever wrote them onto the lead itself.
  // Never set from a generic info@/office@ contact (no name to set).
  const hasName = best.type !== "generic" && (best.firstName || best.lastName);
  await leadsRepo.updateGrowthLead(db, leadId, {
    enrichment: updatedEnrichment,
    personalizationFacts: facts,
    firstName: hasName ? best.firstName : undefined,
    lastName: hasName ? best.lastName : undefined,
    contactName: hasName ? [best.firstName, best.lastName].filter(Boolean).join(" ") || undefined : undefined,
  });

  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "contact_enriched",
    targetType: "growth_lead",
    targetId: leadId,
    details: { source: "hunter", position: best.position, confidence: best.confidence },
  });
}
