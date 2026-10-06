import Link from "next/link";
import { listCreatorApplicationsAdmin, type CreatorApplicationStatusFilter } from "@tallyvis/api";
import { cn } from "@tallyvis/ui";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";

/**
 * Founding Creator Applications V1 — the admin review queue (see
 * docs/decisions/0045-creator-applications.md). Server-side tab
 * filtering via the URL's own query string, the same plain-`<Link>`
 * pattern `/admin/businesses` already uses — no client JS, no Server
 * Action just to switch tabs.
 */

const TABS: { key: CreatorApplicationStatusFilter; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

function isStatusFilter(value: string | undefined): value is CreatorApplicationStatusFilter {
  return TABS.some((tab) => tab.key === value);
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatFollowers(count: number | undefined): string {
  if (count === undefined) return "—";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
};

export default async function AdminCreatorApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { db, session } = await requireAdminContext();
  const { tab: rawTab } = await searchParams;
  const tab: CreatorApplicationStatusFilter = isStatusFilter(rawTab) ? rawTab : "pending";

  const applications = await listCreatorApplicationsAdmin(db, session, tab);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/admin/creators" className="text-xs font-medium text-ink-faint hover:text-ink-soft">
          ← Creators
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Creator Applications</h1>
        <p className="text-ink-soft">Inbound requests to join the Founding Creator Program — someone found TallyVis on their own.</p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "pending" ? "/admin/creators/applications" : `/admin/creators/applications?tab=${t.key}`}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium",
              tab === t.key ? "bg-accent-strong text-paper" : "text-ink-soft hover:bg-paper-alt",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {applications.length === 0 ? (
        <EmptyState
          heading={tab === "pending" ? "No pending applications." : `No ${tab === "all" ? "" : tab} applications.`}
          description="Applications submitted at /creators/join will show up here."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
              <tr>
                <th className="px-4 py-3 font-medium">Creator / channel</th>
                <th className="px-4 py-3 font-medium">Applicant</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Platform</th>
                <th className="px-4 py-3 font-medium">Audience</th>
                <th className="px-4 py-3 font-medium">Submitted</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {applications.map((application) => (
                <tr key={application.id}>
                  <td className="px-4 py-3 font-medium text-ink">
                    <Link href={`/admin/creators/applications/${application.id}`} className="hover:underline">
                      {application.creatorOrBrandName}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{application.name}</td>
                  <td className="px-4 py-3 text-ink-soft">{application.email}</td>
                  <td className="px-4 py-3 text-ink-soft">{application.primaryPlatform}</td>
                  <td className="px-4 py-3 text-ink-soft">{formatFollowers(application.followersApprox)}</td>
                  <td className="px-4 py-3 text-ink-soft">{formatDateTime(application.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_BADGE_CLASS[application.status])}>
                      {application.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
