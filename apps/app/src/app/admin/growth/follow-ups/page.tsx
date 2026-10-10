import Link from "next/link";
import { listGrowthQueueAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";

function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AdminGrowthFollowUpsPage() {
  const { db, session } = await requireAdminContext();
  const drafted = await listGrowthQueueAdmin(db, session, "drafted");
  const followUps = drafted.filter((t) => t.touchNumber > 1).sort((a, b) => (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? ""));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Follow-ups</h1>
        <p className="text-ink-soft">
          Scheduled next touches — drafted automatically after a prior touch sends, and only ever promoted to the real send queue
          after re-checking eligibility (so a reply/unsubscribe/bounce in the meantime cancels it).
        </p>
      </div>

      {followUps.length === 0 ? (
        <EmptyState heading="No follow-ups scheduled." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium">Touch</th>
                <th className="px-4 py-3 font-medium">Scheduled for</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {followUps.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-medium text-ink">
                    <Link href={`/admin/growth/leads/${t.leadId}`} className="hover:underline">
                      {t.leadId}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{t.touchNumber}</td>
                  <td className="px-4 py-3 text-ink-soft">{formatDateTime(t.scheduledFor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
