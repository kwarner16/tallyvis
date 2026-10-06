import Link from "next/link";
import { listGrowthLeadsAdmin } from "@tallyvis/api";
import { GROWTH_LEAD_STATUS_LABELS, GROWTH_QUALIFICATION_STATUS_LABELS, type GrowthLeadStatus, type GrowthQualificationStatus } from "@tallyvis/config";
import { buttonVariants } from "@tallyvis/ui";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { CreateLeadForm } from "@/components/admin/growth/CreateLeadForm";

export default async function AdminGrowthLeadsPage() {
  const { db, session } = await requireAdminContext();
  const leads = await listGrowthLeadsAdmin(db, session, { limit: 200 });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Leads</h1>
          <p className="text-ink-soft">Discovery is provider-driven — no provider is configured, so CSV/paste import is the only way leads enter the system today.</p>
        </div>
        <Link href="/admin/growth/leads/import" className={buttonVariants({ variant: "primary" })}>
          Import leads
        </Link>
      </div>

      <CreateLeadForm />

      {leads.length === 0 ? (
        <EmptyState heading="No leads yet." description="Import a list or add one manually above." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Company</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Score</th>
                <th className="px-4 py-3 font-medium">Qualification</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {leads.map((lead) => (
                <tr key={lead.id}>
                  <td className="px-4 py-3 font-medium text-ink">
                    <Link href={`/admin/growth/leads/${lead.id}`} className="hover:underline">
                      {lead.companyName ?? lead.contactName ?? lead.primaryContactEmail ?? lead.id}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{lead.leadType}</td>
                  <td className="px-4 py-3 text-ink-soft">{lead.leadScore ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-soft">{GROWTH_QUALIFICATION_STATUS_LABELS[lead.qualificationStatus as GrowthQualificationStatus] ?? lead.qualificationStatus}</td>
                  <td className="px-4 py-3 text-ink-soft">{GROWTH_LEAD_STATUS_LABELS[lead.status as GrowthLeadStatus] ?? lead.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
