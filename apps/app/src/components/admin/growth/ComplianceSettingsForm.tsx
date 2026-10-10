"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import type { GrowthComplianceSettings } from "@tallyvis/api";
import { setComplianceSettingsAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function ComplianceSettingsForm({ compliance }: { compliance: GrowthComplianceSettings }) {
  const [state, action, pending] = useActionState(setComplianceSettingsAction, initialState);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <input name="mailingAddressLine1" placeholder="Address line 1" defaultValue={compliance.mailingAddressLine1} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="mailingAddressLine2" placeholder="Address line 2 (optional)" defaultValue={compliance.mailingAddressLine2} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="city" placeholder="City" defaultValue={compliance.city} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="state" placeholder="State" defaultValue={compliance.state} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="postalCode" placeholder="Postal code" defaultValue={compliance.postalCode} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="country" placeholder="Country" defaultValue={compliance.country ?? "US"} required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <div className="sm:col-span-2">
        <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
          {pending ? "Saving…" : "Save address"}
        </button>
        {state.error ? <p className="mt-2 text-sm text-red-700">{state.error}</p> : null}
      </div>
    </form>
  );
}
