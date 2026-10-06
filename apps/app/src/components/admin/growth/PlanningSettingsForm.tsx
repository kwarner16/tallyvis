"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import type { GrowthSettings } from "@tallyvis/api";
import { updatePlanningSettingsAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function PlanningSettingsForm({ settings }: { settings: GrowthSettings }) {
  const [state, action, pending] = useActionState(updatePlanningSettingsAction, initialState);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs text-ink-faint">
        Planning conversion rate (e.g. 0.01 = 1%)
        <input name="planningConversionRate" type="number" step="0.001" min={0} max={1} defaultValue={settings.planningConversionRate} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-faint">
        Target customers/week
        <input name="targetCustomersPerWeek" type="number" step="0.5" min={0} defaultValue={settings.targetCustomersPerWeek} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-faint">
        Sending days/week
        <input name="sendingDaysPerWeek" type="number" min={1} max={7} defaultValue={settings.sendingDaysPerWeek} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-faint">
        Minimum sample size before showing an &ldquo;actual&rdquo; conversion rate
        <input name="minSampleSizeForActualRate" type="number" min={1} defaultValue={settings.minSampleSizeForActualRate} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      </label>
      <div className="sm:col-span-2">
        <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state.error ? <p className="mt-2 text-sm text-red-700">{state.error}</p> : null}
      </div>
    </form>
  );
}
