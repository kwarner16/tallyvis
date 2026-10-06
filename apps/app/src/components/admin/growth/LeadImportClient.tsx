"use client";

import { useActionState } from "react";
import { buttonVariants, cn } from "@tallyvis/ui";
import { previewLeadImportAction, importLeadsAction, type ImportPreviewState } from "@/lib/growthAdminActions";

const initialState: ImportPreviewState = {};

const STATUS_LABELS: Record<string, string> = {
  new: "New",
  duplicate: "Already in Growth Engine",
  possible_duplicate: "Possible duplicate",
  invalid: "Invalid",
};

const STATUS_BADGE_CLASS: Record<string, string> = {
  new: "bg-green-100 text-green-700",
  duplicate: "bg-paper-alt text-ink-faint",
  possible_duplicate: "bg-amber-100 text-amber-800",
  invalid: "bg-red-100 text-red-700",
};

/** Two-step paste-preview-import flow, same pattern as Sales/Creator Outreach — the commit action re-parses/re-classifies the raw text server-side rather than trusting this preview. */
export function LeadImportClient() {
  const [previewState, previewAction, previewPending] = useActionState(previewLeadImportAction, initialState);
  const [importState, importAction, importPending] = useActionState(importLeadsAction, initialState);
  const classification = previewState.classification;

  return (
    <div className="flex flex-col gap-6">
      <form action={previewAction} className="flex flex-col gap-3">
        <div className="flex gap-3">
          <select name="leadType" defaultValue={previewState.leadType ?? "sales"} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
            <option value="sales">Sales (window cleaning businesses)</option>
            <option value="creator">Creator</option>
          </select>
        </div>
        <textarea
          name="rawText"
          rows={10}
          defaultValue={previewState.rawText}
          placeholder={"Company Name | Contact Name | Email | Phone | Website | City | State | Source\nABC Window Cleaning | Dana | dana@example.com | (352) 555-1234 | abc.example.com | Ocala | FL | Manual research"}
          className="w-full rounded-lg border border-line bg-paper px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-faint"
        />
        <button type="submit" disabled={previewPending} className={buttonVariants({ variant: "outline", className: "self-start" })}>
          {previewPending ? "Checking…" : "Preview import"}
        </button>
        {previewState.error ? <p className="text-sm text-red-700">{previewState.error}</p> : null}
      </form>

      {classification ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm font-medium text-ink">
            {classification.rows.length} row{classification.rows.length === 1 ? "" : "s"} detected — {classification.counts.new} new,{" "}
            {classification.counts.duplicate} already in Growth Engine, {classification.counts.possible_duplicate} possible duplicate
            {classification.counts.possible_duplicate === 1 ? "" : "s"}, {classification.counts.invalid} invalid.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-paper-alt text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-4 py-3 font-medium">Line</th>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {classification.rows.map((row) => (
                  <tr key={row.lineNumber}>
                    <td className="px-4 py-3 text-ink-faint">{row.lineNumber}</td>
                    <td className="px-4 py-3 font-medium text-ink">{row.companyName || "—"}</td>
                    <td className="px-4 py-3 text-ink-soft">{row.email || "—"}</td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_BADGE_CLASS[row.status])}>{STATUS_LABELS[row.status]}</span>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{row.status === "invalid" ? row.errors.join(" ") : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form action={importAction}>
            <input type="hidden" name="rawText" value={previewState.rawText ?? ""} />
            <input type="hidden" name="leadType" value={previewState.leadType ?? "sales"} />
            <button type="submit" disabled={importPending || classification.counts.new === 0} className={buttonVariants({ variant: "primary" })}>
              {importPending ? "Importing…" : `Import ${classification.counts.new} New Lead${classification.counts.new === 1 ? "" : "s"}`}
            </button>
            {importState.error ? <p className="mt-2 text-sm text-red-700">{importState.error}</p> : null}
          </form>
        </section>
      ) : null}
    </div>
  );
}
