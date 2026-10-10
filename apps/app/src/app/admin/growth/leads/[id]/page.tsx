import Link from "next/link";
import { notFound } from "next/navigation";
import { getGrowthLeadDetailAdmin, getLeadResearchRecord } from "@tallyvis/api";
import {
  GROWTH_LEAD_STATUS_LABELS,
  GROWTH_QUALIFICATION_STATUS_LABELS,
  GROWTH_SALES_SCORING_SIGNALS,
  GROWTH_CREATOR_SCORING_SIGNALS,
  type GrowthLeadStatus,
  type GrowthQualificationStatus,
} from "@tallyvis/config";
import { buttonVariants } from "@tallyvis/ui";
import { requireAdminContext } from "@/lib/adminSession";
import { rejectLeadAction, scoreLeadAction, refreshLeadResearchAction } from "@/lib/growthAdminActions";
import { AddFactForm } from "@/components/admin/growth/AddFactForm";
import { LinkOrConvertForm } from "@/components/admin/growth/LinkOrConvertForm";
import { RecordReplyForm } from "@/components/admin/growth/RecordReplyForm";

function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AdminGrowthLeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, session } = await requireAdminContext();
  const { id } = await params;
  const detail = await getGrowthLeadDetailAdmin(db, session, id);
  if (!detail) notFound();

  const { lead, contacts, touches, replies } = detail;
  const signals = lead.leadType === "creator" ? GROWTH_CREATOR_SCORING_SIGNALS : GROWTH_SALES_SCORING_SIGNALS;
  const appliedSignalKeys = new Set(lead.scoreReason.map((r) => r.key));
  const research = getLeadResearchRecord(lead);
  const foundSignals = research ? Object.entries(research.signals).filter(([, v]) => v !== undefined && v.value !== "unknown") : [];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/admin/growth/leads" className="text-xs font-medium text-ink-faint hover:text-ink-soft">
            ← Leads
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{lead.companyName ?? lead.contactName ?? lead.id}</h1>
          <p className="text-ink-soft">
            {GROWTH_LEAD_STATUS_LABELS[lead.status as GrowthLeadStatus] ?? lead.status} ·{" "}
            {GROWTH_QUALIFICATION_STATUS_LABELS[lead.qualificationStatus as GrowthQualificationStatus] ?? lead.qualificationStatus} · Score{" "}
            {lead.leadScore ?? "—"}
          </p>
        </div>
        <form action={rejectLeadAction}>
          <input type="hidden" name="leadId" value={lead.id} />
          <input type="hidden" name="reason" value="Rejected by admin." />
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            Reject lead
          </button>
        </form>
      </div>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-paper p-6">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Contact</h2>
          <p className="text-sm text-ink">{lead.contactName ?? "—"}</p>
          <p className="text-sm text-ink-soft">{lead.primaryContactEmail ?? "No email on file"}</p>
          <p className="text-sm text-ink-soft">{lead.phone ?? "—"}</p>
          <p className="text-sm text-ink-soft">{lead.website ?? "—"}</p>
          <p className="text-sm text-ink-soft">{[lead.city, lead.state, lead.country].filter(Boolean).join(", ") || "—"}</p>
          {contacts.length > 1 ? (
            <div className="mt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">All contacts</p>
              <ul className="mt-1 text-sm text-ink-soft">
                {contacts.map((c) => (
                  <li key={c.id}>
                    {c.email} {c.isPrimary ? "(primary)" : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl border border-line bg-paper p-6">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Scoring</h2>
          <form action={scoreLeadAction} className="flex flex-col gap-2">
            <input type="hidden" name="leadId" value={lead.id} />
            {Object.entries(signals).map(([key, signal]) => (
              <label key={key} className="flex items-center gap-2 text-sm text-ink-soft">
                <input type="checkbox" name="signalKeys" value={key} defaultChecked={appliedSignalKeys.has(key)} />
                {signal.label} ({signal.points > 0 ? "+" : ""}
                {signal.points})
              </label>
            ))}
            <button type="submit" className={buttonVariants({ variant: "primary", className: "mt-2 self-start" })}>
              Re-score
            </button>
          </form>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-faint">Website research</h2>
          <form action={refreshLeadResearchAction}>
            <input type="hidden" name="leadId" value={lead.id} />
            <button type="submit" className={buttonVariants({ variant: "outline", className: "text-xs" })}>
              {research ? "Re-research website (discards current research)" : "Research website now"}
            </button>
          </form>
        </div>
        {!research ? (
          <p className="text-sm text-ink-soft">Not yet researched.</p>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-soft">
              Last attempted {formatDateTime(research.attemptedAt)} · provider {research.provider} · {research.pagesFetched.length} page(s) fetched
              {research.pagesFailed.length > 0 ? `, ${research.pagesFailed.length} failed` : ""}
            </p>
            {research.failureReason ? <p className="text-amber-700">{research.failureReason}</p> : null}
            {research.businessDescription ? <p className="text-ink">{research.businessDescription}</p> : null}
            {foundSignals.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {foundSignals.map(([key, result]) => {
                  const v = result!;
                  return (
                    <li key={key} className="text-xs text-ink-faint">
                      <span className="font-medium text-ink-soft">
                        {key} = {String(v.value)}
                      </span>
                      {v.value !== "unknown" ? ` — "${v.evidence}" (${v.sourceUrl})` : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Personalization facts (evidence)</h2>
        {lead.personalizationFacts.length === 0 ? (
          <p className="text-sm text-ink-soft">No evidence recorded yet — generated emails will use a generic, non-personalized variant.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lead.personalizationFacts.map((fact, i) => (
              <li key={i} className="rounded-lg border border-line bg-paper-alt p-3 text-sm">
                <p className="text-ink">{fact.fact}</p>
                <p className="text-xs text-ink-faint">
                  {fact.sourceType} {fact.sourceUrl ? `· ${fact.sourceUrl}` : ""} · {formatDateTime(fact.retrievedAt)}
                  {fact.confidence !== undefined ? ` · confidence ${fact.confidence}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
        <AddFactForm leadId={lead.id} />
      </section>

      <section className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-faint">Convert this lead</h2>
        <LinkOrConvertForm leadId={lead.id} leadType={lead.leadType} alreadyConverted={Boolean(lead.convertedBusinessId || lead.convertedCreatorId)} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Touches ({touches.length})</h2>
        {touches.length === 0 ? (
          <p className="text-sm text-ink-soft">No touches yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {touches.map((t) => (
              <div key={t.id} className="rounded-lg border border-line bg-paper p-4 text-sm">
                <p className="font-medium text-ink">
                  Touch {t.touchNumber} — {t.status} {t.scheduledFor ? `· scheduled ${formatDateTime(t.scheduledFor)}` : ""}
                </p>
                <p className="text-ink-soft">{t.subject}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Replies ({replies.length})</h2>
        {replies.map((r) => (
          <div key={r.id} className="rounded-lg border border-line bg-paper p-4 text-sm">
            <p className="font-medium text-ink">
              {r.category} · {formatDateTime(r.receivedAt)}
            </p>
            <p className="text-ink-soft">{r.rawText}</p>
          </div>
        ))}
        <RecordReplyForm leadId={lead.id} />
      </section>
    </div>
  );
}
