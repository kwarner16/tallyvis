import { getGrowthAnalyticsOverviewAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { MetricCard } from "@/components/dashboard/MetricCard";

export default async function AdminGrowthAnalyticsPage() {
  const { db, session } = await requireAdminContext();
  const overview = await getGrowthAnalyticsOverviewAdmin(db, session);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Analytics</h1>
        <p className="text-ink-soft">Computed on demand from live data — no snapshot/rollup table.</p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Funnel</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <MetricCard label="Discovered" value={String(overview.funnel.discovered)} />
          <MetricCard label="Qualified" value={String(overview.funnel.qualified)} />
          <MetricCard label="Contacted" value={String(overview.funnel.contacted)} />
          <MetricCard label="Replied" value={String(overview.funnel.replied)} />
          <MetricCard label="Interested" value={String(overview.funnel.interested)} />
          <MetricCard label="Converted" value={String(overview.funnel.converted)} />
        </div>
      </section>

      {(
        [
          ["Today", overview.today],
          ["This Week", overview.thisWeek],
          ["Last 30 Days", overview.last30Days],
        ] as const
      ).map(([label, metrics]) => (
        <section key={label} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-ink">{label}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
            <MetricCard label="Discovered" value={String(metrics.leadsDiscovered)} />
            <MetricCard label="Qualified" value={String(metrics.leadsQualified)} sublabel={`${(metrics.qualificationRate * 100).toFixed(0)}% rate`} />
            <MetricCard label="Sent" value={String(metrics.emailsSent)} />
            <MetricCard label="Bounced" value={String(metrics.emailsBounced)} />
            <MetricCard label="Failed" value={String(metrics.emailsFailed)} />
            <MetricCard label="Replies" value={String(metrics.replies)} />
            <MetricCard label="Positive" value={String(metrics.positiveReplies)} />
            <MetricCard label="Unsubscribed" value={String(metrics.unsubscribes)} />
          </div>
        </section>
      ))}
    </div>
  );
}
