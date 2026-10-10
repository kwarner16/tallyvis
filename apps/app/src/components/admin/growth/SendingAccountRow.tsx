import { buttonVariants } from "@tallyvis/ui";
import type { GrowthSendingAccount } from "@tallyvis/api";
import { toggleSendingAccountAction } from "@/lib/growthAdminActions";

export function SendingAccountRow({ account }: { account: GrowthSendingAccount }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="font-semibold text-ink">
          {account.displayName} — {account.email}
        </p>
        <p className="text-sm text-ink-soft">
          {account.enabled ? "Enabled" : "Disabled"} · {account.outboundEnabled ? "Outbound enabled" : "Outbound disabled"} · daily limit{" "}
          {account.dailyLimit} ({account.sendsToday} sent today)
        </p>
      </div>
      <form action={toggleSendingAccountAction} className="flex gap-2">
        <input type="hidden" name="id" value={account.id} />
        <input type="hidden" name="enabled" value={(!account.enabled).toString()} />
        <input type="hidden" name="outboundEnabled" value={(!account.outboundEnabled).toString()} />
        <button type="submit" className={buttonVariants({ variant: account.enabled && account.outboundEnabled ? "outline" : "primary" })}>
          {account.enabled && account.outboundEnabled ? "Disable" : "Enable outbound"}
        </button>
      </form>
    </div>
  );
}
