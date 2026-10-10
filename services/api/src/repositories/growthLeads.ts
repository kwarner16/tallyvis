import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). A growth lead is
 * never itself a `Business`/`Creator` — see `convertedBusinessId`/
 * `convertedCreatorId`'s own comments for the one safe, explicit link.
 */

export interface PersonalizationFact {
  fact: string;
  sourceType: string;
  sourceUrl?: string;
  retrievedAt: string;
  confidence?: number;
}

export interface GrowthLead {
  id: string;
  leadType: string;
  companyName?: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  title?: string;
  primaryContactEmail?: string;
  primaryNormalizedEmail?: string;
  domain?: string;
  website?: string;
  phone?: string;
  city?: string;
  state?: string;
  country?: string;
  industry?: string;
  businessType?: string;
  source?: string;
  sourceUrl?: string;
  discoveryMethod?: string;
  discoveredAt: string;
  leadScore?: number;
  scoreReason: { key: string; label: string; points: number }[];
  qualificationStatus: string;
  qualificationReason?: string;
  enrichment: Record<string, unknown>;
  researchSummary?: string;
  personalizationFacts: PersonalizationFact[];
  campaignId?: string;
  status: string;
  owner?: string;
  lastContactedAt?: string;
  nextActionAt?: string;
  repliedAt?: string;
  convertedAt?: string;
  convertedBusinessId?: string;
  convertedCreatorId?: string;
  unsubscribeTokenHash?: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthLeadRow {
  id: string;
  lead_type: string;
  company_name: string | null;
  contact_name: string | null;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  primary_contact_email: string | null;
  primary_normalized_email: string | null;
  domain: string | null;
  website: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  industry: string | null;
  business_type: string | null;
  source: string | null;
  source_url: string | null;
  discovery_method: string | null;
  discovered_at: string;
  lead_score: number | null;
  score_reason_json: string;
  qualification_status: string;
  qualification_reason: string | null;
  enrichment_json: string;
  research_summary: string | null;
  personalization_facts_json: string;
  campaign_id: string | null;
  status: string;
  owner: string | null;
  last_contacted_at: string | null;
  next_action_at: string | null;
  replied_at: string | null;
  converted_at: string | null;
  converted_business_id: string | null;
  converted_creator_id: string | null;
  unsubscribe_token_hash: string | null;
  created_at: string;
  updated_at: string;
}

function toGrowthLead(row: GrowthLeadRow): GrowthLead {
  return {
    id: row.id,
    leadType: row.lead_type,
    companyName: row.company_name ?? undefined,
    contactName: row.contact_name ?? undefined,
    firstName: row.first_name ?? undefined,
    lastName: row.last_name ?? undefined,
    title: row.title ?? undefined,
    primaryContactEmail: row.primary_contact_email ?? undefined,
    primaryNormalizedEmail: row.primary_normalized_email ?? undefined,
    domain: row.domain ?? undefined,
    website: row.website ?? undefined,
    phone: row.phone ?? undefined,
    city: row.city ?? undefined,
    state: row.state ?? undefined,
    country: row.country ?? undefined,
    industry: row.industry ?? undefined,
    businessType: row.business_type ?? undefined,
    source: row.source ?? undefined,
    sourceUrl: row.source_url ?? undefined,
    discoveryMethod: row.discovery_method ?? undefined,
    discoveredAt: row.discovered_at,
    leadScore: row.lead_score ?? undefined,
    scoreReason: JSON.parse(row.score_reason_json) as GrowthLead["scoreReason"],
    qualificationStatus: row.qualification_status,
    qualificationReason: row.qualification_reason ?? undefined,
    enrichment: JSON.parse(row.enrichment_json) as Record<string, unknown>,
    researchSummary: row.research_summary ?? undefined,
    personalizationFacts: JSON.parse(row.personalization_facts_json) as PersonalizationFact[],
    campaignId: row.campaign_id ?? undefined,
    status: row.status,
    owner: row.owner ?? undefined,
    lastContactedAt: row.last_contacted_at ?? undefined,
    nextActionAt: row.next_action_at ?? undefined,
    repliedAt: row.replied_at ?? undefined,
    convertedAt: row.converted_at ?? undefined,
    convertedBusinessId: row.converted_business_id ?? undefined,
    convertedCreatorId: row.converted_creator_id ?? undefined,
    unsubscribeTokenHash: row.unsubscribe_token_hash ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateGrowthLeadInput {
  leadType: string;
  companyName?: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  title?: string;
  domain?: string;
  website?: string;
  phone?: string;
  city?: string;
  state?: string;
  country?: string;
  industry?: string;
  businessType?: string;
  source?: string;
  sourceUrl?: string;
  discoveryMethod?: string;
  campaignId?: string;
  unsubscribeTokenHash?: string;
}

export async function createGrowthLead(db: Queryable, input: CreateGrowthLeadInput): Promise<GrowthLead> {
  const id = makeId("growthlead");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_leads
       (id, lead_type, company_name, contact_name, first_name, last_name, title, domain, website, phone,
        city, state, country, industry, business_type, source, source_url, discovery_method, discovered_at,
        campaign_id, status, unsubscribe_token_hash, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'discovered', $21, $19, $19)`,
    [
      id,
      input.leadType,
      input.companyName ?? null,
      input.contactName ?? null,
      input.firstName ?? null,
      input.lastName ?? null,
      input.title ?? null,
      input.domain ?? null,
      input.website ?? null,
      input.phone ?? null,
      input.city ?? null,
      input.state ?? null,
      input.country ?? null,
      input.industry ?? null,
      input.businessType ?? null,
      input.source ?? null,
      input.sourceUrl ?? null,
      input.discoveryMethod ?? null,
      now,
      input.campaignId ?? null,
      input.unsubscribeTokenHash ?? null,
    ],
  );
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE id = $1`, [id]);
  return toGrowthLead(result.rows[0]!);
}

export async function getGrowthLeadById(db: Queryable, id: string): Promise<GrowthLead | undefined> {
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toGrowthLead(row) : undefined;
}

export async function findGrowthLeadByPrimaryNormalizedEmail(db: Queryable, normalizedEmail: string): Promise<GrowthLead | undefined> {
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE primary_normalized_email = $1 LIMIT 1`, [normalizedEmail]);
  const row = result.rows[0];
  return row ? toGrowthLead(row) : undefined;
}

export async function findGrowthLeadsByPrimaryNormalizedEmails(db: Queryable, emails: string[]): Promise<GrowthLead[]> {
  if (emails.length === 0) return [];
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE primary_normalized_email = ANY($1::text[])`, [emails]);
  return result.rows.map(toGrowthLead);
}

/** Phase 2 (ADR 0045) — a Hunter-discovered candidate often has a domain but no email yet; this is the dedup key for that case. */
export async function findGrowthLeadByDomain(db: Queryable, domain: string): Promise<GrowthLead | undefined> {
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE lower(domain) = $1 LIMIT 1`, [domain.toLowerCase()]);
  const row = result.rows[0];
  return row ? toGrowthLead(row) : undefined;
}

export async function findGrowthLeadsByCompanyNames(db: Queryable, names: string[]): Promise<GrowthLead[]> {
  if (names.length === 0) return [];
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads WHERE lower(company_name) = ANY($1::text[])`, [
    names.map((n) => n.toLowerCase()),
  ]);
  return result.rows.map(toGrowthLead);
}

/** The ONE denormalized-cache write (adjustment #4) — called whenever a lead's primary contact changes, never written any other way. */
export async function setPrimaryContactCache(
  db: Queryable,
  leadId: string,
  primaryContactEmail: string | null,
  primaryNormalizedEmail: string | null,
): Promise<void> {
  await db.query(
    `UPDATE growth_leads SET primary_contact_email = $1, primary_normalized_email = $2, updated_at = $3 WHERE id = $4`,
    [primaryContactEmail, primaryNormalizedEmail, new Date().toISOString(), leadId],
  );
}

export interface UpdateGrowthLeadScoringInput {
  leadScore: number;
  scoreReason: GrowthLead["scoreReason"];
  qualificationStatus: string;
  qualificationReason?: string;
}

export async function updateGrowthLeadScoring(db: Queryable, id: string, input: UpdateGrowthLeadScoringInput): Promise<GrowthLead | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_leads SET lead_score = $1, score_reason_json = $2, qualification_status = $3, qualification_reason = $4, updated_at = $5
     WHERE id = $6`,
    [input.leadScore, JSON.stringify(input.scoreReason), input.qualificationStatus, input.qualificationReason ?? null, now, id],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthLeadById(db, id);
}

export interface UpdateGrowthLeadFieldsInput {
  status?: string;
  owner?: string | null;
  lastContactedAt?: string | null;
  nextActionAt?: string | null;
  repliedAt?: string | null;
  campaignId?: string | null;
  researchSummary?: string | null;
  enrichment?: Record<string, unknown>;
  personalizationFacts?: PersonalizationFact[];
  unsubscribeTokenHash?: string | null;
  /** Added for Hunter contact enrichment (see growthContactEnrichment.ts) — the only writer of these three. */
  contactName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

export async function updateGrowthLead(db: Queryable, id: string, input: UpdateGrowthLeadFieldsInput): Promise<GrowthLead | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_leads SET
       status = COALESCE($1, status),
       owner = COALESCE($2, owner),
       last_contacted_at = COALESCE($3, last_contacted_at),
       next_action_at = COALESCE($4, next_action_at),
       replied_at = COALESCE($5, replied_at),
       campaign_id = COALESCE($6, campaign_id),
       research_summary = COALESCE($7, research_summary),
       enrichment_json = COALESCE($8, enrichment_json),
       personalization_facts_json = COALESCE($9, personalization_facts_json),
       unsubscribe_token_hash = COALESCE($10, unsubscribe_token_hash),
       contact_name = COALESCE($11, contact_name),
       first_name = COALESCE($12, first_name),
       last_name = COALESCE($13, last_name),
       updated_at = $14
     WHERE id = $15`,
    [
      input.status,
      input.owner,
      input.lastContactedAt,
      input.nextActionAt,
      input.repliedAt,
      input.campaignId,
      input.researchSummary,
      input.enrichment !== undefined ? JSON.stringify(input.enrichment) : undefined,
      input.personalizationFacts !== undefined ? JSON.stringify(input.personalizationFacts) : undefined,
      input.unsubscribeTokenHash,
      input.contactName,
      input.firstName,
      input.lastName,
      now,
      id,
    ],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthLeadById(db, id);
}

/** Direct status set (no COALESCE) — used when a status needs to move even if falsy/empty, e.g. forcing `unsubscribed`. */
export async function setGrowthLeadStatus(db: Queryable, id: string, status: string, extra?: { repliedAt?: string }): Promise<GrowthLead | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(`UPDATE growth_leads SET status = $1, replied_at = COALESCE($2, replied_at), updated_at = $3 WHERE id = $4`, [
    status,
    extra?.repliedAt ?? null,
    now,
    id,
  ]);
  if (result.rowCount === 0) return undefined;
  return getGrowthLeadById(db, id);
}

/**
 * Sets `converted_business_id` ONLY if neither conversion target is
 * already set — the conditional `WHERE` clause is the real atomicity
 * guarantee (paired with the migration's partial unique indexes and the
 * `chk_growth_leads_single_conversion_target` CHECK) that a lead can
 * never be converted twice or to both kinds of entity. Mirrors
 * `markCreatorProspectConverted` exactly.
 */
export async function markGrowthLeadConvertedToBusiness(db: Queryable, id: string, businessId: string): Promise<GrowthLead | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_leads SET converted_business_id = $1, converted_at = $2, status = 'converted', updated_at = $2
     WHERE id = $3 AND converted_business_id IS NULL AND converted_creator_id IS NULL`,
    [businessId, now, id],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthLeadById(db, id);
}

export async function markGrowthLeadConvertedToCreator(db: Queryable, id: string, creatorId: string): Promise<GrowthLead | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE growth_leads SET converted_creator_id = $1, converted_at = $2, status = 'converted', updated_at = $2
     WHERE id = $3 AND converted_business_id IS NULL AND converted_creator_id IS NULL`,
    [creatorId, now, id],
  );
  if (result.rowCount === 0) return undefined;
  return getGrowthLeadById(db, id);
}

export interface ListGrowthLeadsFilter {
  leadType?: string;
  status?: string;
  campaignId?: string;
  limit?: number;
  offset?: number;
}

export async function listGrowthLeads(db: Queryable, filter: ListGrowthLeadsFilter = {}): Promise<GrowthLead[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filter.leadType) {
    params.push(filter.leadType);
    conditions.push(`lead_type = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    conditions.push(`status = $${params.length}`);
  }
  if (filter.campaignId) {
    params.push(filter.campaignId);
    conditions.push(`campaign_id = $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = filter.limit ?? 200;
  const offset = filter.offset ?? 0;
  params.push(limit, offset);
  const result = await db.query<GrowthLeadRow>(
    `SELECT * FROM growth_leads ${where} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows.map(toGrowthLead);
}

/** Every lead eligible to be considered for a given campaign's queue — contactable status, right lead_type, not already assigned to a DIFFERENT campaign. Ordering/eligibility itself is decided by growthEligibility.ts, not here. */
export async function listCandidateLeadsForCampaign(db: Queryable, campaignId: string, leadType: string, limit: number): Promise<GrowthLead[]> {
  const result = await db.query<GrowthLeadRow>(
    `SELECT * FROM growth_leads
     WHERE lead_type = $1 AND (campaign_id IS NULL OR campaign_id = $2)
       AND qualification_status IN ('qualified', 'high_priority')
     ORDER BY lead_score DESC NULLS LAST, created_at ASC
     LIMIT $3`,
    [leadType, campaignId, limit],
  );
  return result.rows.map(toGrowthLead);
}

export async function countGrowthLeadsByStatus(db: Queryable, sinceIso?: string): Promise<{ status: string; count: number }[]> {
  const result = sinceIso
    ? await db.query<{ status: string; count: string }>(
        `SELECT status, count(*) AS count FROM growth_leads WHERE created_at >= $1 GROUP BY status`,
        [sinceIso],
      )
    : await db.query<{ status: string; count: string }>(`SELECT status, count(*) AS count FROM growth_leads GROUP BY status`);
  return result.rows.map((row) => ({ status: row.status, count: Number(row.count) }));
}

export async function listAllGrowthLeads(db: Queryable): Promise<GrowthLead[]> {
  const result = await db.query<GrowthLeadRow>(`SELECT * FROM growth_leads`);
  return result.rows.map(toGrowthLead);
}
