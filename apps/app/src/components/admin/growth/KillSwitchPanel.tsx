import { buttonVariants } from "@tallyvis/ui";
import { setKillSwitchAction } from "@/lib/growthAdminActions";

export function KillSwitchPanel({ enabled, reason }: { enabled: boolean; reason?: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-red-900">
        {enabled ? `Outbound is PAUSED — ${reason}` : "Outbound is currently active (subject to rollout mode and every other check)."}
      </p>
      <form action={setKillSwitchAction} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="enabled" value={(!enabled).toString()} />
        {!enabled ? (
          <input name="reason" placeholder="Reason for pausing all outbound" required className="min-w-[260px] flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        ) : null}
        <button type="submit" className={buttonVariants({ variant: enabled ? "primary" : "outline" })}>
          {enabled ? "Resume outbound" : "PAUSE ALL OUTBOUND"}
        </button>
      </form>
      <p className="text-xs text-ink-faint">Stops future queued outbound marketing sends only — never breaks transactional TallyVis email.</p>
    </div>
  );
}
