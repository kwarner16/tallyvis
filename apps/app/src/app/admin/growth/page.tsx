import { getGrowthAnalyticsOverviewAdmin, getGoalCalculatorResultAdmin, getGrowthSettingsAdmin } from "@tallyvis/api";
import { GROWTH_ROLLOUT_MODE_LABELS, type GrowthRolloutMode } from "@tallyvis/config";
import { requireAdminContext } from "@/lib/adminSession";
import { MetricCard } from "@/components/dashboard/MetricCard";

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export default async function AdminGrowthOverviewPage() {
  const { db, session } = await requireAdminContext();
  const [overview, goal, settings] = await Promise.all([
    getGrowthAnalyticsOverviewAdmin(db, session),
    getGoalCalculatorResultAdmin(db, session),
    getGrowthSettingsAdmin(db, session),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent-strong">TallyVis Admin</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Growth Engine</h1>
        <p className="text-ink-soft">Internal lead-gen and outbound-email overview.</p>
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 ${
          settings.killSwitchEnabled ? "border-red-300 bg-red-50" : "border-line bg-paper"
        }`}
      >
        <div>
          <p className="text-sm font-semibold text-ink">
            Rollout mode: {GROWTH_ROLLOUT_MODE_LABELS[settings.rolloutMode as GrowthRolloutMode] ?? settings.rolloutMode}
          </p>
          {settings.killSwitchEnabled ? (
            <p className="text-sm text-red-700">Outbound kill switch is ENABLED — {settings.killSwitchReason}</p>
          ) : (
            <p className="text-sm text-ink-soft">Outbound kill switch is off.</p>
          )}
        </div>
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

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Today / This Week / Last 30 Days</h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Metric</th>
                <th className="px-4 py-3 font-medium">Today</th>
                <th className="px-4 py-3 font-medium">This Week</th>
                <th className="px-4 py-3 font-medium">Last 30 Days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(
                [
                  ["Leads discovered", "leadsDiscovered"],
                  ["Leads qualified", "leadsQualified"],
                  ["Emails sent", "emailsSent"],
                  ["Emails bounced", "emailsBounced"],
                  ["Replies", "replies"],
                  ["Positive replies", "positiveReplies"],
                  ["Unsubscribes", "unsubscribes"],
                  ["Converted", "converted"],
                ] as const
              ).map(([label, key]) => (
                <tr key={key}>
                  <td className="px-4 py-3 font-medium text-ink">{label}</td>
                  <td className="px-4 py-3 text-ink-soft">{overview.today[key]}</td>
                  <td className="px-4 py-3 text-ink-soft">{overview.thisWeek[key]}</td>
                  <td className="px-4 py-3 text-ink-soft">{overview.last30Days[key]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-5">
        <h2 className="text-lg font-semibold text-ink">Customer acquisition goal calculator</h2>
        <p className="text-sm text-ink-soft">
          Target: <strong>{goal.targetCustomersPerWeek}</strong> new customer(s)/week.
        </p>
        <p className="text-sm">
          Conversion rate:{" "}
          <span className={goal.conversionRateSource === "actual" ? "font-semibold text-green-700" : "font-semibold text-amber-700"}>
            {pct(goal.conversionRate)} ({goal.conversionRateSource === "actual" ? "ACTUAL" : "ESTIMATED — planning assumption"})
          </span>
        </p>
        {goal.insufficientData ? (
          <p className="text-sm text-ink-faint">
            Insufficient historical data ({goal.sampleSize}/{goal.minSampleSizeRequired} contacted leads with a resolved outcome) — using
            the configured planning assumption instead of an observed rate.
          </p>
        ) : (
          <p className="text-sm text-ink-faint">Based on {goal.sampleSize} contacted leads with a resolved outcome.</p>
        )}
        {goal.requiredQualifiedLeadsPerWeek ? (
          <p className="text-sm text-ink">
            At this rate, approximately <strong>{goal.requiredQualifiedLeadsPerWeek}</strong> qualified contacts/week (
            <strong>{goal.requiredQualifiedLeadsPerDay}</strong>/day) would be required. This is never guaranteed, and the system never
            auto-adjusts sending volume based on this number — only an admin can change campaign caps.
          </p>
        ) : null}
      </section>
    </div>
  );
}
