import Link from "next/link";
import { notFound } from "next/navigation";
import { getGrowthCampaignAdmin, listGrowthSendingAccountsAdmin, previewOutboundBatchAdmin } from "@tallyvis/api";
import { GROWTH_ROLLOUT_MODES, GROWTH_ROLLOUT_MODE_LABELS, type GrowthRolloutMode } from "@tallyvis/config";
import { buttonVariants } from "@tallyvis/ui";
import { requireAdminContext } from "@/lib/adminSession";
import { setCampaignActiveAction, runDiscoveryNowAction } from "@/lib/growthAdminActions";
import { UpdateCampaignForm } from "@/components/admin/growth/UpdateCampaignForm";
import { CampaignRolloutModeForm } from "@/components/admin/growth/CampaignRolloutModeForm";

export default async function AdminGrowthCampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ discoveryFound?: string; discoveryCreated?: string; discoveryDuplicates?: string; discoverySuppressed?: string; discoverySkippedReason?: string }>;
}) {
  const { db, session } = await requireAdminContext();
  const { id } = await params;
  const discoveryResult = await searchParams;
  const campaign = await getGrowthCampaignAdmin(db, session, id);
  if (!campaign) notFound();

  const [senders, preview] = await Promise.all([
    listGrowthSendingAccountsAdmin(db, session),
    previewOutboundBatchAdmin(db, session, id, 25),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/admin/growth/campaigns" className="text-xs font-medium text-ink-faint hover:text-ink-soft">
            ← Campaigns
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{campaign.name}</h1>
          <p className="text-ink-soft">
            {campaign.leadType} · {GROWTH_ROLLOUT_MODE_LABELS[campaign.rolloutMode as GrowthRolloutMode] ?? campaign.rolloutMode}
          </p>
        </div>
        <form action={setCampaignActiveAction}>
          <input type="hidden" name="campaignId" value={campaign.id} />
          <input type="hidden" name="active" value={(!campaign.active).toString()} />
          <button type="submit" className={buttonVariants({ variant: campaign.active ? "outline" : "primary" })}>
            {campaign.active ? "Pause campaign" : "Activate campaign"}
          </button>
        </form>
      </div>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Configuration</h2>
        <UpdateCampaignForm campaign={campaign} senders={senders} />
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Discovery</h2>
        <p className="mb-3 text-sm text-ink-soft">
          Runs automatically on the `growth-discover` cron sweep once this campaign is active and a query is configured above (sales
          leads only, Hunter.io). This button runs the same thing immediately — useful for a Shadow-mode smoke test.
        </p>
        {discoveryResult.discoverySkippedReason ? (
          <p className="mb-3 text-sm text-amber-700">Discovery did not run: {discoveryResult.discoverySkippedReason}</p>
        ) : discoveryResult.discoveryFound !== undefined ? (
          <p className="mb-3 text-sm text-ink">
            Last run: found {discoveryResult.discoveryFound}, created {discoveryResult.discoveryCreated}, duplicates{" "}
            {discoveryResult.discoveryDuplicates}, suppressed {discoveryResult.discoverySuppressed}.
          </p>
        ) : null}
        <form action={runDiscoveryNowAction}>
          <input type="hidden" name="campaignId" value={campaign.id} />
          <button type="submit" disabled={!campaign.discoveryQuery?.trim()} className={buttonVariants({ variant: "outline" })}>
            Run discovery now
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Rollout mode</h2>
        <p className="mb-3 text-sm text-ink-soft">
          A campaign can never be more autonomous than the global rollout mode, and moving to Limited Autonomous/Normal requires
          compliance configuration, an enabled sending account, and a passing SPF/DKIM/DMARC deliverability check.
        </p>
        <CampaignRolloutModeForm campaignId={campaign.id} currentMode={campaign.rolloutMode} modes={GROWTH_ROLLOUT_MODES} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Dry-run preview ({preview.length} candidate{preview.length === 1 ? "" : "s"})</h2>
        <p className="text-sm text-ink-soft">
          Who would be contacted next, which are rejected, and exactly why — computed with the same eligibility check the real sender
          uses, so this can never drift out of sync.
        </p>
        {preview.length === 0 ? (
          <p className="text-sm text-ink-soft">No qualified candidate leads for this campaign yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-4 py-3 font-medium">Lead</th>
                  <th className="px-4 py-3 font-medium">Eligible</th>
                  <th className="px-4 py-3 font-medium">Why / blockers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.map((entry) => (
                  <tr key={entry.lead.id}>
                    <td className="px-4 py-3 font-medium text-ink">
                      <Link href={`/admin/growth/leads/${entry.lead.id}`} className="hover:underline">
                        {entry.lead.companyName ?? entry.lead.id}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className={entry.eligible ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                        {entry.eligible ? "Eligible" : "Blocked"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{entry.blockers.join(" ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
