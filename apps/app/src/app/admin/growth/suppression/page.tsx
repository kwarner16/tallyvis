import { listGrowthSuppressionAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { AddSuppressionForm } from "@/components/admin/growth/AddSuppressionForm";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AdminGrowthSuppressionPage() {
  const { db, session } = await requireAdminContext();
  const entries = await listGrowthSuppressionAdmin(db, session);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Suppression List</h1>
        <p className="text-ink-soft">
          Overrides every campaign and sending account. Entries here are never deleted by this admin UI — that is deliberate, to
          prevent accidental re-contact.
        </p>
      </div>

      <AddSuppressionForm />

      {entries.length === 0 ? (
        <EmptyState heading="Nothing suppressed yet." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Domain</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 text-ink">{e.email ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-soft">{e.domain ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-soft">{e.reason}</td>
                  <td className="px-4 py-3 text-ink-soft">{e.source ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-soft">{formatDateTime(e.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
