import type { Queryable } from "../db/pg/client";
import type { AuthSession } from "../auth/session";
import { listAcquisitionSummaryRows } from "../repositories/businessAcquisition";

/**
 * The internal CEO/admin view's acquisition breakdown (SEO Growth Engine
 * phase 2, see docs/decisions/0044-acquisition-attribution.md, finished
 * during the integration/autonomous-growth merge with
 * feature/self-serve-activation's `businesses.activated_at`). Raw counts
 * grouped by source, plus how many of those businesses activated — the
 * exact event is `createQuotePublic` recording a real public-estimator
 * quote submission (see `services/activation.ts`), never a dashboard read
 * or embed page view. No rate is computed from tiny sample sizes beyond
 * what's shown: `activationRate` is `0` (not fabricated, not `null`) when
 * a source has zero businesses, matching `calculateActivationSummary`'s
 * existing convention in `services/admin.ts`. `session` is accepted
 * purely for this codebase's "every service function takes a caller's
 * AuthSession" convention (see CLAUDE.md); this data isn't tenant-scoped
 * (it's a platform-wide admin metric), so it isn't used to filter
 * anything here — same shape as `getAdminOverview`.
 */
export interface AcquisitionSourceSummary {
  source: string;
  businesses: number;
  activeSubscriptions: number;
  activatedBusinesses: number;
  activationRate: number;
}

export interface AcquisitionOverview {
  totalAttributedBusinesses: number;
  totalActivatedBusinesses: number;
  bySource: AcquisitionSourceSummary[];
}

export async function getAcquisitionOverview(db: Queryable, _session: AuthSession): Promise<AcquisitionOverview> {
  const rows = await listAcquisitionSummaryRows(db);

  const bySourceMap = new Map<string, AcquisitionSourceSummary>();
  for (const row of rows) {
    const existing =
      bySourceMap.get(row.source) ??
      { source: row.source, businesses: 0, activeSubscriptions: 0, activatedBusinesses: 0, activationRate: 0 };
    existing.businesses += 1;
    if (row.subscriptionStatus === "active") existing.activeSubscriptions += 1;
    if (row.activatedAt !== null) existing.activatedBusinesses += 1;
    bySourceMap.set(row.source, existing);
  }

  const bySource = Array.from(bySourceMap.values())
    .map((summary) => ({
      ...summary,
      activationRate: summary.businesses === 0 ? 0 : summary.activatedBusinesses / summary.businesses,
    }))
    .sort((a, b) => b.businesses - a.businesses);

  return {
    totalAttributedBusinesses: rows.length,
    totalActivatedBusinesses: rows.filter((r) => r.activatedAt !== null).length,
    bySource,
  };
}
