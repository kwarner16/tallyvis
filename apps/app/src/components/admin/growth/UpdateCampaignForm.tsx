"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import type { GrowthCampaign, GrowthSendingAccount } from "@tallyvis/api";
import { updateCampaignAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

export function UpdateCampaignForm({ campaign, senders }: { campaign: GrowthCampaign; senders: GrowthSendingAccount[] }) {
  const [state, action, pending] = useActionState(updateCampaignAction, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="campaignId" value={campaign.id} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Qualification threshold (0-100)
          <input name="qualificationThreshold" type="number" min={0} max={100} defaultValue={campaign.qualificationThreshold} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Campaign daily cap
          <input name="dailyCap" type="number" min={0} defaultValue={campaign.dailyCap} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Per-sender daily cap
          <input name="perSenderCap" type="number" min={0} defaultValue={campaign.perSenderCap} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Send window start
          <input name="sendWindowStart" type="time" defaultValue={campaign.sendWindowStart} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Send window end
          <input name="sendWindowEnd" type="time" defaultValue={campaign.sendWindowEnd} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Max touches
          <input name="maxTouches" type="number" min={1} max={10} defaultValue={campaign.maxTouches} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Min days between touches
          <input name="minDaysBetweenTouches" type="number" min={1} defaultValue={campaign.minDaysBetweenTouches} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Hunter Discover query (e.g. &ldquo;window cleaning&rdquo;) — {campaign.leadType === "sales" ? "sales leads only" : "not used for creator leads"}
          <input name="discoveryQuery" defaultValue={campaign.discoveryQuery} placeholder="window cleaning" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-faint">
          Location
          <input name="discoveryLocation" defaultValue={campaign.discoveryLocation} placeholder="United States" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </label>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Sender pool</p>
        {senders.length === 0 ? (
          <p className="text-sm text-ink-soft">No sending accounts configured yet — see Senders.</p>
        ) : (
          <div className="flex flex-col gap-1">
            {senders.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm text-ink-soft">
                <input type="checkbox" name="senderPool" value={s.id} defaultChecked={campaign.senderPool.includes(s.id)} />
                {s.displayName} ({s.email}) {s.enabled && s.outboundEnabled ? "" : "— not outbound-enabled"}
              </label>
            ))}
          </div>
        )}
      </div>

      <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary", className: "self-start" })}>
        {pending ? "Saving…" : "Save configuration"}
      </button>
      {state.error ? <p className="text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}
