import Link from "next/link";
import { listGrowthRepliesAdmin } from "@tallyvis/api";
import { GROWTH_REPLY_CATEGORY_LABELS, type GrowthReplyCategory } from "@tallyvis/config";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AdminGrowthRepliesPage() {
  const { db, session } = await requireAdminContext();
  const replies = await listGrowthRepliesAdmin(db, session);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Replies</h1>
        <p className="text-ink-soft">
          No inbound-reply provider is credentialed in this phase — log a reply from a lead&apos;s own detail page. Recording a reply
          immediately stops all further automated touches for that lead.
        </p>
      </div>

      {replies.length === 0 ? (
        <EmptyState heading="No replies logged yet." />
      ) : (
        <div className="flex flex-col gap-3">
          {replies.map((r) => (
            <div key={r.id} className="rounded-2xl border border-line bg-paper p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/admin/growth/leads/${r.leadId}`} className="font-semibold text-ink hover:underline">
                  View lead
                </Link>
                <span className="rounded-full bg-paper-alt px-2 py-0.5 text-xs font-semibold text-ink-soft">
                  {GROWTH_REPLY_CATEGORY_LABELS[r.category as GrowthReplyCategory] ?? r.category}
                </span>
              </div>
              <p className="mt-2 text-sm text-ink-soft">{r.rawText}</p>
              <p className="mt-2 text-xs text-ink-faint">{formatDateTime(r.receivedAt)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
