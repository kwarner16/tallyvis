import type { Queryable } from "../db/pg/client";
import type { AuthSession } from "../auth/session";
import { listAcquisitionSummaryRows } from "../repositories/businessAcquisition";

/**
 * The internal CEO/admin view's acquisition breakdown (SEO Growth Engine
 * phase 2 — see docs/decisions/0044-acquisition-attribution.md). Raw
 * counts grouped by source, nothing more — no rates computed from tiny
 * sample sizes, no chart. `session` is accepted purely for this
 * codebase's "every service function takes a caller's AuthSession"
 * convention (see CLAUDE.md); this data isn't tenant-scoped (it's a
 * platform-wide admin metric), so it isn't used to filter anything here —
 * same shape as `getAdminOverview`.
 *
 * `activatedBusinesses`/`activationRate` are deliberately NOT included:
 * `businesses.activated_at` doesn't exist on this branch yet (see
 * feature/self-serve-activation, not merged as of this writing). Once it
 * does, `listAcquisitionSummaryRows` gains one more joined column and this
 * function gains one more derived count — no other change needed. See the
 * phase's final report, "Branch Integration."
 */
export interface AcquisitionSourceSummary {
  source: string;
  businesses: number;
  activeSubscriptions: number;
}

export interface AcquisitionOverview {
  totalAttributedBusinesses: number;
  bySource: AcquisitionSourceSummary[];
}

export async function getAcquisitionOverview(db: Queryable, _session: AuthSession): Promise<AcquisitionOverview> {
  const rows = await listAcquisitionSummaryRows(db);

  const bySourceMap = new Map<string, AcquisitionSourceSummary>();
  for (const row of rows) {
    const existing = bySourceMap.get(row.source) ?? { source: row.source, businesses: 0, activeSubscriptions: 0 };
    existing.businesses += 1;
    if (row.subscriptionStatus === "active") existing.activeSubscriptions += 1;
    bySourceMap.set(row.source, existing);
  }

  const bySource = Array.from(bySourceMap.values()).sort((a, b) => b.businesses - a.businesses);

  return {
    totalAttributedBusinesses: rows.length,
    bySource,
  };
}
