import Link from "next/link";
import { listGrowthQueueAdmin, listFailedGrowthJobsAdmin, listGrowthSendingAccountsAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { ApproveAndSendForm } from "@/components/admin/growth/ApproveAndSendForm";

function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AdminGrowthQueuePage() {
  const { db, session } = await requireAdminContext();
  const [drafted, queued, claimed, failedJobs, senders] = await Promise.all([
    listGrowthQueueAdmin(db, session, "drafted"),
    listGrowthQueueAdmin(db, session, "queued"),
    listGrowthQueueAdmin(db, session, "claimed"),
    listFailedGrowthJobsAdmin(db, session),
    listGrowthSendingAccountsAdmin(db, session),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Email Queue</h1>
        <p className="text-ink-soft">
          A touch&apos;s status is its queue state — drafted (never auto-sent in Shadow mode; in Approval mode, use &ldquo;Approve &amp;
          Send&rdquo; below to send one intentionally), queued (will be sent by the next cron sweep), claimed (a send is in progress).
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Drafted — awaiting approval / Shadow mode ({drafted.length})</h2>
        {drafted.length === 0 ? (
          <p className="text-sm text-ink-soft">None.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-4 py-3 font-medium">Lead</th>
                  <th className="px-4 py-3 font-medium">Touch</th>
                  <th className="px-4 py-3 font-medium">Subject</th>
                  <th className="px-4 py-3 font-medium">Scheduled for</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {drafted.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-medium text-ink">
                      <Link href={`/admin/growth/leads/${t.leadId}`} className="hover:underline">
                        {t.leadId}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{t.touchNumber}</td>
                    <td className="px-4 py-3 text-ink-soft">{t.subject}</td>
                    <td className="px-4 py-3 text-ink-soft">{formatDateTime(t.scheduledFor)}</td>
                    <td className="px-4 py-3">
                      <ApproveAndSendForm touchId={t.id} senders={senders} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {(
        [
          ["Queued", queued],
          ["Claimed (sending)", claimed],
        ] as const
      ).map(([label, rows]) => (
        <section key={label} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-ink">
            {label} ({rows.length})
          </h2>
          {rows.length === 0 ? (
            <p className="text-sm text-ink-soft">None.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
                  <tr>
                    <th className="px-4 py-3 font-medium">Lead</th>
                    <th className="px-4 py-3 font-medium">Touch</th>
                    <th className="px-4 py-3 font-medium">Subject</th>
                    <th className="px-4 py-3 font-medium">Scheduled for</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-3 font-medium text-ink">
                        <Link href={`/admin/growth/leads/${t.leadId}`} className="hover:underline">
                          {t.leadId}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-ink-soft">{t.touchNumber}</td>
                      <td className="px-4 py-3 text-ink-soft">{t.subject}</td>
                      <td className="px-4 py-3 text-ink-soft">{formatDateTime(t.scheduledFor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Failed background jobs ({failedJobs.length})</h2>
        {failedJobs.length === 0 ? (
          <EmptyState heading="No failed jobs." />
        ) : (
          <div className="flex flex-col gap-2">
            {failedJobs.map((j) => (
              <div key={j.id} className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
                <p className="font-medium text-ink">
                  {j.jobType} — {j.targetType} {j.targetId}
                </p>
                <p className="text-ink-soft">{j.lastError}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
