"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { createLeadAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function CreateLeadForm() {
  const [state, action, pending] = useActionState(createLeadAction, initialState);

  return (
    <details className="rounded-2xl border border-line bg-paper p-5">
      <summary className="cursor-pointer text-sm font-semibold text-ink">Add a lead manually</summary>
      <form action={action} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <select name="leadType" defaultValue="sales" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
          <option value="sales">Sales (window cleaning business)</option>
          <option value="creator">Creator</option>
        </select>
        <input name="companyName" placeholder="Company / display name" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="contactName" placeholder="Contact name" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="email" type="email" placeholder="Email" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="website" placeholder="Website" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="phone" placeholder="Phone" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="city" placeholder="City" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="state" placeholder="State" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <input name="source" placeholder="Source (e.g. manual research)" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        <div className="sm:col-span-2">
          <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
            {pending ? "Adding…" : "Add lead"}
          </button>
          {state.error ? <p className="mt-2 text-sm text-red-700">{state.error}</p> : null}
        </div>
      </form>
    </details>
  );
}
