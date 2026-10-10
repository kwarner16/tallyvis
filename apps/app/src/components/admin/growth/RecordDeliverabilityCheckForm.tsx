"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { recordDeliverabilityCheckAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

/** Admin-RECORDED, never auto-claimed (spec section 9) — this stores what Kyle checked manually (e.g. an external mail-tester or his DNS provider's dashboard), not a live verification call. */
export function RecordDeliverabilityCheckForm({ sendingAccountId }: { sendingAccountId: string }) {
  const [state, action, pending] = useActionState(recordDeliverabilityCheckAction, initialState);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-3">
      <input type="hidden" name="sendingAccountId" value={sendingAccountId} />
      {(["spfStatus", "dkimStatus", "dmarcStatus"] as const).map((field) => (
        <label key={field} className="flex flex-col gap-1 text-xs text-ink-faint">
          {field.replace("Status", "").toUpperCase()}
          <select name={field} defaultValue="unknown" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
            <option value="unknown">Unknown</option>
            <option value="pass">Pass</option>
            <option value="fail">Fail</option>
          </select>
        </label>
      ))}
      <label className="flex items-center gap-2 text-sm text-ink-soft">
        <input type="checkbox" name="fromDomainAligned" />
        From-domain aligned
      </label>
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "outline" })}>
        {pending ? "Recording…" : "Record check"}
      </button>
      {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}
