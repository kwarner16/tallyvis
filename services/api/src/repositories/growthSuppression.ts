import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). App code never
 * deletes a row here (spec sections 16/17). A suppression may be keyed
 * by email, domain, or both.
 */

export interface GrowthSuppressionEntry {
  id: string;
  email?: string;
  domain?: string;
  reason: string;
  source?: string;
  createdAt: string;
}

interface GrowthSuppressionRow {
  id: string;
  email: string | null;
  domain: string | null;
  reason: string;
  source: string | null;
  created_at: string;
}

function toEntry(row: GrowthSuppressionRow): GrowthSuppressionEntry {
  return { id: row.id, email: row.email ?? undefined, domain: row.domain ?? undefined, reason: row.reason, source: row.source ?? undefined, createdAt: row.created_at };
}

export interface AddGrowthSuppressionInput {
  email?: string;
  domain?: string;
  reason: string;
  source?: string;
}

export async function addGrowthSuppressionEntry(db: Queryable, input: AddGrowthSuppressionInput): Promise<GrowthSuppressionEntry> {
  const id = makeId("growthsuppression");
  const now = new Date().toISOString();
  await db.query(`INSERT INTO growth_suppression (id, email, domain, reason, source, created_at) VALUES ($1, $2, $3, $4, $5, $6)`, [
    id,
    input.email ?? null,
    input.domain ?? null,
    input.reason,
    input.source ?? null,
    now,
  ]);
  const result = await db.query<GrowthSuppressionRow>(`SELECT * FROM growth_suppression WHERE id = $1`, [id]);
  return toEntry(result.rows[0]!);
}

export async function isEmailSuppressed(db: Queryable, normalizedEmail: string): Promise<boolean> {
  const result = await db.query<{ count: string }>(`SELECT count(*) AS count FROM growth_suppression WHERE lower(email) = $1`, [normalizedEmail]);
  return Number(result.rows[0]?.count ?? 0) > 0;
}

export async function isDomainSuppressed(db: Queryable, domain: string): Promise<boolean> {
  const result = await db.query<{ count: string }>(`SELECT count(*) AS count FROM growth_suppression WHERE lower(domain) = $1`, [domain.toLowerCase()]);
  return Number(result.rows[0]?.count ?? 0) > 0;
}

/** Batch form — one round trip for a whole eligibility pass over many leads/contacts at once rather than one query per address. */
export async function listSuppressedEmails(db: Queryable, normalizedEmails: string[]): Promise<Set<string>> {
  if (normalizedEmails.length === 0) return new Set();
  const result = await db.query<{ email: string }>(`SELECT DISTINCT lower(email) AS email FROM growth_suppression WHERE lower(email) = ANY($1::text[])`, [
    normalizedEmails,
  ]);
  return new Set(result.rows.map((r) => r.email));
}

export async function listSuppressedDomains(db: Queryable, domains: string[]): Promise<Set<string>> {
  if (domains.length === 0) return new Set();
  const result = await db.query<{ domain: string }>(`SELECT DISTINCT lower(domain) AS domain FROM growth_suppression WHERE lower(domain) = ANY($1::text[])`, [
    domains.map((d) => d.toLowerCase()),
  ]);
  return new Set(result.rows.map((r) => r.domain));
}

export async function listGrowthSuppressionEntries(db: Queryable, limit = 500): Promise<GrowthSuppressionEntry[]> {
  const result = await db.query<GrowthSuppressionRow>(`SELECT * FROM growth_suppression ORDER BY created_at DESC LIMIT $1`, [limit]);
  return result.rows.map(toEntry);
}
