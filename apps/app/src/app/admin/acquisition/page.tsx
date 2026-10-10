import { getAcquisitionOverview } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { MetricCard } from "@/components/dashboard/MetricCard";

const SOURCE_LABELS: Record<string, string> = {
  organic_search: "Organic search",
  direct: "Direct",
  referral: "Referral (other site)",
};

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/**
 * Minimal acquisition view (SEO Growth Engine phase 2 — see
 * docs/decisions/0048-acquisition-attribution.md). Raw counts by
 * marketing source, deliberately not a BI dashboard: no chart, and no
 * rate shown without its raw numerator/denominator alongside it.
 * "Active subscriptions" by source is included because it's cheap and
 * trustworthy to join (the subscriptions table is already real).
 * "Activated" (closing the loop with feature/self-serve-activation,
 * merged alongside this phase) answers, per source: how many of these
 * businesses ever completed a real public-estimator quote submission —
 * the same `activated_at` the `/admin` overview already reports on
 * platform-wide, never derived here from a dashboard read or embed page
 * view.
 */
export default async function AdminAcquisitionPage() {
  const { db, session } = await requireAdminContext();
  const overview = await getAcquisitionOverview(db, session);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent-strong">TallyVis Admin</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Acquisition</h1>
        <p className="text-ink-soft">
          Which marketing source each business&rsquo;s first touch with tallyvis.com looked like, at
          signup, and whether that business went on to activate (a real public-estimator quote
          submission). Businesses that signed up before this was built have no row here — not counted
          as &ldquo;unknown,&rdquo; simply absent.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <MetricCard label="Attributed businesses" value={String(overview.totalAttributedBusinesses)} />
        <MetricCard label="Activated" value={String(overview.totalActivatedBusinesses)} />
      </div>

      {overview.bySource.length === 0 ? (
        <p className="text-sm text-ink-soft">No attributed signups yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-semibold uppercase tracking-wide text-ink-faint">
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Businesses</th>
                <th className="px-4 py-3">Activated</th>
                <th className="px-4 py-3">Activation rate</th>
                <th className="px-4 py-3">Active subscriptions</th>
              </tr>
            </thead>
            <tbody>
              {overview.bySource.map((row) => (
                <tr key={row.source} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-medium text-ink">{sourceLabel(row.source)}</td>
                  <td className="px-4 py-3 text-ink-soft">{row.businesses}</td>
                  <td className="px-4 py-3 text-ink-soft">{row.activatedBusinesses}</td>
                  <td className="px-4 py-3 text-ink-soft">
                    {row.businesses === 0 ? "—" : `${Math.round(row.activationRate * 100)}%`}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{row.activeSubscriptions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
