import Link from "next/link";
import { notFound } from "next/navigation";
import { getCreatorApplicationDetailAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { ApproveApplicationForm } from "@/components/admin/creatorApplications/ApproveApplicationForm";
import { RejectApplicationForm } from "@/components/admin/creatorApplications/RejectApplicationForm";

function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatFollowers(count: number | undefined): string {
  if (count === undefined) return "—";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

export default async function AdminCreatorApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, session } = await requireAdminContext();
  const { id } = await params;
  const application = await getCreatorApplicationDetailAdmin(db, session, id);
  if (!application) notFound();

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/admin/creators/applications" className="text-xs font-medium text-ink-faint hover:text-ink-soft">
          ← Creator Applications
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{application.creatorOrBrandName}</h1>
        <p className="text-ink-soft">
          Applied {formatDateTime(application.createdAt)} · {application.primaryPlatform}
          {application.followersApprox !== undefined ? ` · ~${formatFollowers(application.followersApprox)} followers` : ""}
        </p>
      </div>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Applicant</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-faint">Name</dt>
            <dd className="text-sm text-ink">{application.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Email</dt>
            <dd className="text-sm text-ink">
              <a href={`mailto:${application.email}`} className="hover:underline">
                {application.email}
              </a>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Primary platform</dt>
            <dd className="text-sm text-ink">{application.primaryPlatform}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Profile URL</dt>
            <dd className="text-sm text-ink">
              <a href={application.profileUrl} target="_blank" rel="noopener noreferrer" className="text-accent-strong hover:underline">
                {application.profileUrl} →
              </a>
            </dd>
          </div>
          {application.otherPlatforms.length > 0 ? (
            <div className="sm:col-span-2">
              <dt className="text-xs text-ink-faint">Other platforms</dt>
              <dd className="flex flex-wrap gap-3">
                {application.otherPlatforms.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="text-sm text-accent-strong hover:underline">
                    {url} →
                  </a>
                ))}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Content & interest</h2>
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-xs text-ink-faint">What kind of content do they make?</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{application.contentDescription}</p>
          </div>
          {application.whyJoin ? (
            <div>
              <p className="text-xs text-ink-faint">Why they want to join</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{application.whyJoin}</p>
            </div>
          ) : null}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Review status</h2>
        {application.status === "pending" ? (
          <p className="text-sm font-medium text-amber-700">Pending review.</p>
        ) : (
          <div className="flex flex-col gap-1 text-sm">
            <p className={`font-medium ${application.status === "approved" ? "text-green-700" : "text-red-700"}`}>
              {application.status === "approved" ? "Approved" : "Rejected"} · {formatDateTime(application.reviewedAt)}
            </p>
            {application.adminNotes ? <p className="text-ink-soft">Note: {application.adminNotes}</p> : null}
            {application.convertedCreatorId ? (
              <Link href={`/admin/creators/${application.convertedCreatorId}`} className="font-medium text-accent-strong hover:underline">
                View creator →
              </Link>
            ) : null}
          </div>
        )}
      </section>

      {application.status === "pending" ? (
        <>
          <section className="rounded-2xl border border-line bg-paper p-6">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Approve</h2>
            <ApproveApplicationForm application={application} />
          </section>

          <section className="rounded-2xl border border-line bg-paper p-6">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Reject</h2>
            <RejectApplicationForm applicationId={application.id} />
          </section>
        </>
      ) : null}
    </div>
  );
}
