import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/**
 * Founding Creator Applications V1 (see
 * docs/decisions/0045-creator-applications.md). An application is never
 * a `creators` row itself — see `converted_creator_id`'s own comment in
 * the migration for the one safe, explicit link between the two.
 */

export interface CreatorApplication {
  id: string;
  name: string;
  email: string;
  /** Lowercased/trimmed — the primary email-based duplicate-detection key. */
  normalizedEmail: string;
  creatorOrBrandName: string;
  primaryPlatform: string;
  profileUrl: string;
  /** Canonical host+path — the secondary URL-based duplicate-detection key. Only ever set from a profile_url that passed the http(s)-only safety check. */
  normalizedProfileUrl?: string;
  otherPlatforms: string[];
  contentDescription: string;
  followersApprox?: number;
  whyJoin?: string;
  status: string;
  adminNotes: string;
  reviewedAt?: string;
  reviewedByUserId?: string;
  convertedCreatorId?: string;
  createdAt: string;
  updatedAt: string;
}

interface CreatorApplicationRow {
  id: string;
  name: string;
  email: string;
  normalized_email: string;
  creator_or_brand_name: string;
  primary_platform: string;
  profile_url: string;
  normalized_profile_url: string | null;
  other_platforms_json: string;
  content_description: string;
  followers_approx: number | null;
  why_join: string | null;
  status: string;
  admin_notes: string;
  reviewed_at: string | null;
  reviewed_by_user_id: string | null;
  converted_creator_id: string | null;
  created_at: string;
  updated_at: string;
}

function toCreatorApplication(row: CreatorApplicationRow): CreatorApplication {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    normalizedEmail: row.normalized_email,
    creatorOrBrandName: row.creator_or_brand_name,
    primaryPlatform: row.primary_platform,
    profileUrl: row.profile_url,
    normalizedProfileUrl: row.normalized_profile_url ?? undefined,
    otherPlatforms: JSON.parse(row.other_platforms_json) as string[],
    contentDescription: row.content_description,
    followersApprox: row.followers_approx ?? undefined,
    whyJoin: row.why_join ?? undefined,
    status: row.status,
    adminNotes: row.admin_notes,
    reviewedAt: row.reviewed_at ?? undefined,
    reviewedByUserId: row.reviewed_by_user_id ?? undefined,
    convertedCreatorId: row.converted_creator_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateCreatorApplicationInput {
  name: string;
  email: string;
  normalizedEmail: string;
  creatorOrBrandName: string;
  primaryPlatform: string;
  profileUrl: string;
  normalizedProfileUrl?: string;
  otherPlatforms?: string[];
  contentDescription: string;
  followersApprox?: number;
  whyJoin?: string;
}

export async function createCreatorApplication(db: Queryable, input: CreateCreatorApplicationInput): Promise<CreatorApplication> {
  const id = makeId("creatorapplication");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO creator_applications
       (id, name, email, normalized_email, creator_or_brand_name, primary_platform, profile_url, normalized_profile_url,
        other_platforms_json, content_description, followers_approx, why_join, status, admin_notes, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', '', $13, $13)`,
    [
      id,
      input.name,
      input.email,
      input.normalizedEmail,
      input.creatorOrBrandName,
      input.primaryPlatform,
      input.profileUrl,
      input.normalizedProfileUrl ?? null,
      JSON.stringify(input.otherPlatforms ?? []),
      input.contentDescription,
      input.followersApprox ?? null,
      input.whyJoin ?? null,
      now,
    ],
  );
  const result = await db.query<CreatorApplicationRow>(`SELECT * FROM creator_applications WHERE id = $1`, [id]);
  return toCreatorApplication(result.rows[0]!);
}

export async function getCreatorApplicationById(db: Queryable, id: string): Promise<CreatorApplication | undefined> {
  const result = await db.query<CreatorApplicationRow>(`SELECT * FROM creator_applications WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toCreatorApplication(row) : undefined;
}

/**
 * The basic abuse/flood guard (see the ADR's "Duplicate handling"
 * section): a PENDING application with the same normalized email OR the
 * same normalized profile URL is treated as "already in the queue" and
 * no second row is created — but only while it's still pending. A
 * previously rejected (or already-approved) applicant can submit again
 * later; only an unreviewed duplicate is suppressed.
 */
export async function findPendingCreatorApplicationByIdentity(
  db: Queryable,
  identity: { normalizedEmail: string; normalizedProfileUrl?: string },
): Promise<CreatorApplication | undefined> {
  const result = await db.query<CreatorApplicationRow>(
    `SELECT * FROM creator_applications
     WHERE status = 'pending' AND (normalized_email = $1 OR ($2::text IS NOT NULL AND normalized_profile_url = $2))
     LIMIT 1`,
    [identity.normalizedEmail, identity.normalizedProfileUrl ?? null],
  );
  const row = result.rows[0];
  return row ? toCreatorApplication(row) : undefined;
}

export type CreatorApplicationStatusFilter = "pending" | "approved" | "rejected" | "all";

/** Pending always sorts first regardless of filter, oldest-first within each group — the brief's own "pending applications should be the default priority." */
export async function listCreatorApplications(db: Queryable, filter: CreatorApplicationStatusFilter): Promise<CreatorApplication[]> {
  const result =
    filter === "all"
      ? await db.query<CreatorApplicationRow>(
          `SELECT * FROM creator_applications ORDER BY (status = 'pending') DESC, created_at ASC`,
        )
      : await db.query<CreatorApplicationRow>(
          `SELECT * FROM creator_applications WHERE status = $1 ORDER BY created_at ASC`,
          [filter],
        );
  return result.rows.map(toCreatorApplication);
}

export async function countPendingCreatorApplications(db: Queryable): Promise<number> {
  const result = await db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM creator_applications WHERE status = 'pending'`);
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Rejects an application — but ONLY while it's still pending (the
 * conditional `WHERE` is the real atomicity guarantee, same shape as
 * `markCreatorProspectConverted`). Returns `undefined` if the application
 * doesn't exist or was already reviewed (approved OR rejected), so the
 * service layer can give a clear "already reviewed" error rather than
 * silently re-stamping.
 */
export async function rejectCreatorApplication(
  db: Queryable,
  id: string,
  input: { adminNotes: string; reviewedByUserId: string },
): Promise<CreatorApplication | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE creator_applications
     SET status = 'rejected', admin_notes = $1, reviewed_at = $2, reviewed_by_user_id = $3, updated_at = $2
     WHERE id = $4 AND status = 'pending'`,
    [input.adminNotes, now, input.reviewedByUserId, id],
  );
  if (result.rowCount === 0) return undefined;
  return getCreatorApplicationById(db, id);
}

/**
 * Marks an application approved AND links it to the just-created
 * creator, in one conditional `UPDATE ... WHERE status = 'pending'` —
 * the same shape as `markCreatorProspectConverted`'s own comment
 * explains: this is the actual atomicity guarantee (paired with the
 * migration's own partial unique index on `converted_creator_id`) that
 * prevents the same application being approved twice, even under a
 * concurrent double-submit. See `services/creatorApplications.ts`'s
 * `approveCreatorApplicationAdmin` for how this is used inside a
 * transaction together with `createCreatorAdmin`.
 */
export async function approveCreatorApplication(
  db: Queryable,
  id: string,
  input: { creatorId: string; adminNotes: string; reviewedByUserId: string },
): Promise<CreatorApplication | undefined> {
  const now = new Date().toISOString();
  const result = await db.query(
    `UPDATE creator_applications
     SET status = 'approved', admin_notes = $1, reviewed_at = $2, reviewed_by_user_id = $3, converted_creator_id = $4, updated_at = $2
     WHERE id = $5 AND status = 'pending'`,
    [input.adminNotes, now, input.reviewedByUserId, input.creatorId, id],
  );
  if (result.rowCount === 0) return undefined;
  return getCreatorApplicationById(db, id);
}
