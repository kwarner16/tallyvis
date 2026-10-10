"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { createCampaignAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function CreateCampaignForm() {
  const [state, action, pending] = useActionState(createCampaignAction, initialState);
  return (
    <details className="rounded-2xl border border-line bg-paper p-5">
      <summary className="cursor-pointer text-sm font-semibold text-ink">New campaign</summary>
      <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
        <input name="name" placeholder="Campaign name" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <select name="leadType" defaultValue="sales" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
          <option value="sales">Sales</option>
          <option value="creator">Creator</option>
        </select>
        <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
          {pending ? "Creating…" : "Create campaign"}
        </button>
        {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
      </form>
    </details>
  );
}
