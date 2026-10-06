import type { Queryable } from "../db/pg/client";
import * as contactsRepo from "../repositories/growthLeadContacts";
import type { GrowthLeadContact } from "../repositories/growthLeadContacts";
import * as leadsRepo from "../repositories/growthLeads";

export type { GrowthLeadContact } from "../repositories/growthLeadContacts";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md, adjustment #4). The
 * only place `growth_leads.primary_contact_email`/`primary_normalized_email`
 * are written — every caller that adds/changes a lead's contacts goes
 * through this file so that denormalized cache can never drift out of
 * sync with `growth_lead_contacts`.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeGrowthEmail(input: string): string | undefined {
  const trimmed = input.trim().toLowerCase();
  return EMAIL_PATTERN.test(trimmed) ? trimmed : undefined;
}

export interface AddGrowthLeadContactInput {
  leadId: string;
  email: string;
  label?: string;
  isPrimary: boolean;
  source?: string;
}

/** Internal — not admin-gated itself; callers (growthLeads.ts, growthImport.ts) are. */
export async function addGrowthLeadContact(db: Queryable, input: AddGrowthLeadContactInput): Promise<GrowthLeadContact> {
  const normalized = normalizeGrowthEmail(input.email);
  if (!normalized) throw new Error(`"${input.email}" is not a valid email address.`);

  return db.transaction(async (tx) => {
    const contact = await contactsRepo.createGrowthLeadContact(tx, {
      leadId: input.leadId,
      email: input.email.trim(),
      normalizedEmail: normalized,
      label: input.label,
      isPrimary: input.isPrimary,
      source: input.source,
    });
    if (input.isPrimary) {
      await contactsRepo.clearOtherPrimaryContacts(tx, input.leadId, contact.id);
      await leadsRepo.setPrimaryContactCache(tx, input.leadId, contact.email, contact.normalizedEmail);
    }
    return contact;
  });
}

export async function listGrowthLeadContacts(db: Queryable, leadId: string): Promise<GrowthLeadContact[]> {
  return contactsRepo.listGrowthLeadContactsByLeadId(db, leadId);
}

/** Every contact of a BATCH of leads, grouped by lead id — the shape `growthEligibility.ts` needs to check suppression across all of a lead's addresses, not just the primary. */
export async function listGrowthLeadContactsGroupedByLeadId(db: Queryable, leadIds: string[]): Promise<Map<string, GrowthLeadContact[]>> {
  const contacts = await contactsRepo.listGrowthLeadContactsByLeadIds(db, leadIds);
  const map = new Map<string, GrowthLeadContact[]>();
  for (const contact of contacts) {
    const list = map.get(contact.leadId) ?? [];
    list.push(contact);
    map.set(contact.leadId, list);
  }
  return map;
}
