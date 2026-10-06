"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { createSendingAccountAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function CreateSendingAccountForm() {
  const [state, action, pending] = useActionState(createSendingAccountAction, initialState);
  return (
    <details className="rounded-2xl border border-line bg-paper p-5">
      <summary className="cursor-pointer text-sm font-semibold text-ink">New sending account</summary>
      <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
        <select name="provider" defaultValue="gmail" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
          <option value="gmail">Google Workspace / Gmail</option>
        </select>
        <input name="displayName" placeholder="Display name (e.g. Kyle)" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="email" type="email" placeholder="Sending address" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="dailyLimit" type="number" min={1} defaultValue={10} className="w-24 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
          {pending ? "Creating…" : "Create"}
        </button>
        {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
      </form>
    </details>
  );
}
