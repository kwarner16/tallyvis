import { buttonVariants } from "@tallyvis/ui";
import type { GrowthSendingAccountCredential } from "@tallyvis/api";
import { disconnectGmailAction } from "@/lib/growthAdminActions";

function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). Never
 * pretends an inbox is connected — the only source of truth is a real
 * `growth_sending_account_credentials` row, read fresh on every page
 * load, never cached/assumed.
 */
export function GmailConnectionPanel({ sendingAccountId, connection }: { sendingAccountId: string; connection: GrowthSendingAccountCredential | undefined }) {
  if (connection) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-ink">
            Connected as <span className="font-medium">{connection.connectedGoogleEmail}</span>
          </p>
          <p className="text-xs text-ink-faint">Scopes: {connection.scopes.join(", ")} · Connected {formatDateTime(connection.connectedAt)}</p>
        </div>
        <form action={disconnectGmailAction}>
          <input type="hidden" name="sendingAccountId" value={sendingAccountId} />
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            Disconnect
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-ink-soft">Not connected.</p>
      <a href={`/api/growth/gmail-oauth/start?sendingAccountId=${sendingAccountId}`} className={buttonVariants({ variant: "primary" })}>
        Connect Gmail
      </a>
    </div>
  );
}
