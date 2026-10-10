"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { addPersonalizationFactAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

/** Spec/ADR 0044 adjustment #6 — every personalization fact must carry evidence (a source), never be invented. */
export function AddFactForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(addPersonalizationFactAction, initialState);
  return (
    <form action={action} className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
      <input type="hidden" name="leadId" value={leadId} />
      <input name="fact" placeholder="e.g. you offer residential and commercial window cleaning" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <div className="flex flex-wrap gap-2">
        <select name="sourceType" defaultValue="manual_research" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
          <option value="manual_research">Manual research</option>
          <option value="website">Business website</option>
          <option value="social_media">Social media</option>
          <option value="other">Other</option>
        </select>
        <input name="sourceUrl" placeholder="Source URL (optional)" className="flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      </div>
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "outline", className: "self-start" })}>
        {pending ? "Adding…" : "Add fact"}
      </button>
      {state.error ? <p className="text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}
