import Link from "next/link";
import { listGrowthCampaignsAdmin } from "@tallyvis/api";
import { GROWTH_ROLLOUT_MODE_LABELS, type GrowthRolloutMode } from "@tallyvis/config";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { CreateCampaignForm } from "@/components/admin/growth/CreateCampaignForm";

export default async function AdminGrowthCampaignsPage() {
  const { db, session } = await requireAdminContext();
  const campaigns = await listGrowthCampaignsAdmin(db, session);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Campaigns</h1>
        <p className="text-ink-soft">New campaigns default to Shadow mode and cannot be more autonomous than the global rollout mode.</p>
      </div>

      <CreateCampaignForm />

      {campaigns.length === 0 ? (
        <EmptyState heading="No campaigns yet." description="Create one above." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3 font-medium">Rollout mode</th>
                <th className="px-4 py-3 font-medium">Daily cap</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium text-ink">
                    <Link href={`/admin/growth/campaigns/${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{c.leadType}</td>
                  <td className="px-4 py-3 text-ink-soft">{c.active ? "Active" : "Paused"}</td>
                  <td className="px-4 py-3 text-ink-soft">{GROWTH_ROLLOUT_MODE_LABELS[c.rolloutMode as GrowthRolloutMode] ?? c.rolloutMode}</td>
                  <td className="px-4 py-3 text-ink-soft">{c.dailyCap}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
