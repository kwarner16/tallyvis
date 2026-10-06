import type { Queryable } from "../db/pg/client";

/**
 * The durable, server-side record of "this business's first touch with
 * tallyvis.com looked like this" — see
 * db/pg/migrations/0022_acquisition_attribution.sql's own comment. Exactly
 * one row per business, at most, enforced by the PRIMARY KEY on
 * business_id: once written, no code path in this repo ever updates it.
 * See services/acquisitionAttribution.ts for the write path.
 */
export interface BusinessAcquisition {
  businessId: string;
  source: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referrerHost?: string;
  landingPath?: string;
  firstTouchAt?: string;
  createdAt: string;
}

interface BusinessAcquisitionRow {
  business_id: string;
  source: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  referrer_host: string | null;
  landing_path: string | null;
  first_touch_at: string | null;
  created_at: string;
}

function toBusinessAcquisition(row: BusinessAcquisitionRow): BusinessAcquisition {
  return {
    businessId: row.business_id,
    source: row.source,
    utmSource: row.utm_source ?? undefined,
    utmMedium: row.utm_medium ?? undefined,
    utmCampaign: row.utm_campaign ?? undefined,
    utmContent: row.utm_content ?? undefined,
    utmTerm: row.utm_term ?? undefined,
    referrerHost: row.referrer_host ?? undefined,
    landingPath: row.landing_path ?? undefined,
    firstTouchAt: row.first_touch_at ?? undefined,
    createdAt: row.created_at,
  };
}

export interface CreateBusinessAcquisitionInput {
  businessId: string;
  source: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  referrerHost?: string;
  landingPath?: string;
  firstTouchAt?: string;
}

/**
 * The one and only INSERT for this table. `ON CONFLICT (business_id) DO
 * NOTHING` makes "a business is attributed at most once" true by the
 * database itself, not just caller discipline — mirrors
 * `creator_referrals`' identical reasoning (see that migration's comment),
 * even though the practical trigger here is different: `signUp` only ever
 * calls this once per business, so the realistic case is a retried/duplicate
 * call after a transient error, not a competing attribution source.
 */
export async function createBusinessAcquisition(
  db: Queryable,
  input: CreateBusinessAcquisitionInput,
): Promise<BusinessAcquisition> {
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO business_acquisition
       (business_id, source, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_host, landing_path, first_touch_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (business_id) DO NOTHING`,
    [
      input.businessId,
      input.source,
      input.utmSource ?? null,
      input.utmMedium ?? null,
      input.utmCampaign ?? null,
      input.utmContent ?? null,
      input.utmTerm ?? null,
      input.referrerHost ?? null,
      input.landingPath ?? null,
      input.firstTouchAt ?? null,
      now,
    ],
  );
  const created = await getBusinessAcquisitionByBusinessId(db, input.businessId);
  if (!created) throw new Error("Failed to read back the acquisition attribution that was just created.");
  return created;
}

export async function getBusinessAcquisitionByBusinessId(db: Queryable, businessId: string): Promise<BusinessAcquisition | undefined> {
  const result = await db.query<BusinessAcquisitionRow>(`SELECT * FROM business_acquisition WHERE business_id = $1`, [businessId]);
  const row = result.rows[0];
  return row ? toBusinessAcquisition(row) : undefined;
}

/**
 * One flat row per attributed business, left-joined with that business's
 * current subscription (if any) and its `activated_at` (from
 * feature/self-serve-activation, merged into this same branch) — the
 * same "fetch flat rows, reduce in JS" shape `listReferralSubscriptionRows`
 * already established for an identical admin-reporting need. `status` is
 * `null` when the business has never started a subscription; `activatedAt`
 * is `null` when the business has never completed a real public-estimator
 * quote submission (see `markBusinessActivated`'s own comment — never
 * derived here, only read).
 */
export interface AcquisitionSummaryRow {
  businessId: string;
  source: string;
  subscriptionStatus: string | null;
  activatedAt: string | null;
}

export async function listAcquisitionSummaryRows(db: Queryable): Promise<AcquisitionSummaryRow[]> {
  const result = await db.query<{ business_id: string; source: string; status: string | null; activated_at: string | null }>(
    `SELECT a.business_id, a.source, s.status, b.activated_at
     FROM business_acquisition a
     JOIN businesses b ON b.id = a.business_id
     LEFT JOIN subscriptions s ON s.business_id = a.business_id`,
  );
  return result.rows.map((row) => ({
    businessId: row.business_id,
    source: row.source,
    subscriptionStatus: row.status,
    activatedAt: row.activated_at,
  }));
}
