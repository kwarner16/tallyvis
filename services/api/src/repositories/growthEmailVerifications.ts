import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

/** Autonomous Growth Engine, Phase 1 (see docs/decisions/0046-autonomous-growth-engine.md). Cache so the same address is never re-verified needlessly (spec section 5). */

export interface GrowthEmailVerification {
  id: string;
  normalizedEmail: string;
  result: string;
  provider: string;
  checkedAt: string;
}

interface GrowthEmailVerificationRow {
  id: string;
  normalized_email: string;
  result: string;
  provider: string;
  checked_at: string;
}

function toVerification(row: GrowthEmailVerificationRow): GrowthEmailVerification {
  return { id: row.id, normalizedEmail: row.normalized_email, result: row.result, provider: row.provider, checkedAt: row.checked_at };
}

export async function getGrowthEmailVerification(db: Queryable, normalizedEmail: string): Promise<GrowthEmailVerification | undefined> {
  const result = await db.query<GrowthEmailVerificationRow>(`SELECT * FROM growth_email_verifications WHERE normalized_email = $1`, [normalizedEmail]);
  const row = result.rows[0];
  return row ? toVerification(row) : undefined;
}

/** Upserts the cached result for one address — `ON CONFLICT` so re-verifying (e.g. after a configurable re-check interval) updates in place rather than erroring. */
export async function upsertGrowthEmailVerification(db: Queryable, normalizedEmail: string, result: string, provider: string): Promise<GrowthEmailVerification> {
  const id = makeId("growthemailverification");
  const now = new Date().toISOString();
  await db.query(
    `INSERT INTO growth_email_verifications (id, normalized_email, result, provider, checked_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (normalized_email) DO UPDATE SET result = $3, provider = $4, checked_at = $5`,
    [id, normalizedEmail, result, provider, now],
  );
  const row = await getGrowthEmailVerification(db, normalizedEmail);
  return row!;
}
