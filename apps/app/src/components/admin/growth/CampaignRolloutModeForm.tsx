"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { GROWTH_ROLLOUT_MODE_LABELS, type GrowthRolloutMode } from "@tallyvis/config";
import { setCampaignRolloutModeAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function CampaignRolloutModeForm({ campaignId, currentMode, modes }: { campaignId: string; currentMode: string; modes: readonly string[] }) {
  const [state, action, pending] = useActionState(setCampaignRolloutModeAction, initialState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <select name="rolloutMode" defaultValue={currentMode} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
        {modes.map((m) => (
          <option key={m} value={m}>
            {GROWTH_ROLLOUT_MODE_LABELS[m as GrowthRolloutMode] ?? m}
          </option>
        ))}
      </select>
      <input name="reason" placeholder="Reason for this change" required className="min-w-[240px] flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary" })}>
        {pending ? "Saving…" : "Change rollout mode"}
      </button>
      {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}
