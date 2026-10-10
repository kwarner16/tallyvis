import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). The real, only store
 * of a lead's email addresses — a lead may have more than one contact
 * (adjustment #4). `growth_leads.primary_contact_email`/
 * `primary_normalized_email` are a denormalized cache of the row with
 * `is_primary = true` here, kept in sync by `services/growthLeadContacts.ts`.
 */

export interface GrowthLeadContact {
  id: string;
  leadId: string;
  email: string;
  normalizedEmail: string;
  label?: string;
  isPrimary: boolean;
  source?: string;
  discoveredAt: string;
  createdAt: string;
}

interface GrowthLeadContactRow {
  id: string;
  lead_id: string;
  email: string;
  normalized_email: string;
  label: string | null;
  is_primary: boolean;
  source: string | null;
  discovered_at: string;
  created_at: string;
}

function toGrowthLeadContact(row: GrowthLeadContactRow): GrowthLeadContact {
  return {
    id: row.id,
    leadId: row.lead_id,
    email: row.email,
    normalizedEmail: row.normalized_email,
    label: row.label ?? undefined,
    isPrimary: row.is_primary,
    source: row.source ?? undefined,
    discoveredAt: row.discovered_at,
    createdAt: row.created_at,
  };
}

export interface CreateGrowthLeadContactInput {
  leadId: string;
  email: string;
  normalizedEmail: string;
  label?: string;
  isPrimary: boolean;
  source?: string;
  discoveredAt?: string;
}

export async function createGrowthLeadContact(db: Queryable, input: CreateGrowthLeadContactInput): Promise<GrowthLeadContact> {
  const id = makeId("growthleadcontact");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_lead_contacts (id, lead_id, email, normalized_email, label, is_primary, source, discovered_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, input.leadId, input.email, input.normalizedEmail, input.label ?? null, input.isPrimary, input.source ?? null, input.discoveredAt ?? now, now],
  );
  const result = await db.query<GrowthLeadContactRow>(`SELECT * FROM growth_lead_contacts WHERE id = $1`, [id]);
  return toGrowthLeadContact(result.rows[0]!);
}

export async function listGrowthLeadContactsByLeadId(db: Queryable, leadId: string): Promise<GrowthLeadContact[]> {
  const result = await db.query<GrowthLeadContactRow>(
    `SELECT * FROM growth_lead_contacts WHERE lead_id = $1 ORDER BY is_primary DESC, created_at ASC`,
    [leadId],
  );
  return result.rows.map(toGrowthLeadContact);
}

/** Every contact for a batch of leads in one round trip — used by growthEligibility.ts's "check suppression across ALL contacts, not just the primary" rule. */
export async function listGrowthLeadContactsByLeadIds(db: Queryable, leadIds: string[]): Promise<GrowthLeadContact[]> {
  if (leadIds.length === 0) return [];
  const result = await db.query<GrowthLeadContactRow>(`SELECT * FROM growth_lead_contacts WHERE lead_id = ANY($1::text[])`, [leadIds]);
  return result.rows.map(toGrowthLeadContact);
}

export async function findGrowthLeadContactsByNormalizedEmails(db: Queryable, emails: string[]): Promise<GrowthLeadContact[]> {
  if (emails.length === 0) return [];
  const result = await db.query<GrowthLeadContactRow>(`SELECT * FROM growth_lead_contacts WHERE normalized_email = ANY($1::text[])`, [emails]);
  return result.rows.map(toGrowthLeadContact);
}

/** Demotes every OTHER contact of this lead so at most one `is_primary = true` row ever exists — paired with the migration's own partial unique index as the DB-level backstop. */
export async function clearOtherPrimaryContacts(db: Queryable, leadId: string, keepContactId: string): Promise<void> {
  await db.query(`UPDATE growth_lead_contacts SET is_primary = FALSE WHERE lead_id = $1 AND id != $2`, [leadId, keepContactId]);
}
