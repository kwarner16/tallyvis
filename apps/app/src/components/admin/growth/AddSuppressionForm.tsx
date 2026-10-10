"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { GROWTH_SUPPRESSION_REASONS, type GrowthSuppressionReason } from "@tallyvis/config";
import { addSuppressionAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function AddSuppressionForm() {
  const [state, action, pending] = useActionState(addSuppressionAction, initialState);
  return (
    <details className="rounded-2xl border border-line bg-paper p-5">
      <summary className="cursor-pointer text-sm font-semibold text-ink">Manually suppress an email or domain</summary>
      <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
        <input name="email" type="email" placeholder="Email (optional)" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="domain" placeholder="Domain (optional)" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <select name="reason" defaultValue="manual" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
          {GROWTH_SUPPRESSION_REASONS.map((r: GrowthSuppressionReason) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
          {pending ? "Adding…" : "Suppress"}
        </button>
        {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
      </form>
    </details>
  );
}
