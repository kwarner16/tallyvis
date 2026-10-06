"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { GROWTH_REPLY_CATEGORIES, GROWTH_REPLY_CATEGORY_LABELS, type GrowthReplyCategory } from "@tallyvis/config";
import { recordReplyAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

/** No inbound-reply provider is credentialed in this phase — this is Kyle manually logging a reply he received, which immediately stops all automated touches for this lead (spec section 15). */
export function RecordReplyForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(recordReplyAction, initialState);
  return (
    <form action={action} className="mt-2 flex flex-col gap-2 border-t border-line pt-4">
      <input type="hidden" name="leadId" value={leadId} />
      <textarea name="rawText" placeholder="Paste the reply text" rows={3} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <select name="category" defaultValue="unknown" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
        {GROWTH_REPLY_CATEGORIES.map((c: GrowthReplyCategory) => (
          <option key={c} value={c}>
            {GROWTH_REPLY_CATEGORY_LABELS[c]}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary", className: "self-start" })}>
        {pending ? "Recording…" : "Record reply (stops all automated follow-up)"}
      </button>
      {state.error ? <p className="text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}
