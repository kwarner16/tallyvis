"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import type { GrowthSendingAccount } from "@tallyvis/api";
import { approveAndSendTouchAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md) — the
 * Approval-mode "send this one, intentionally" control. Refused server-
 * side by the same single eligibility gate everything else uses if the
 * effective rollout mode is still Shadow, or for any other reason this
 * specific touch isn't currently eligible — this button is never a
 * bypass.
 */
export function ApproveAndSendForm({ touchId, senders }: { touchId: string; senders: GrowthSendingAccount[] }) {
  const [state, action, pending] = useActionState(approveAndSendTouchAction, initialState);
  const usable = senders.filter((s) => s.enabled && s.outboundEnabled);

  if (usable.length === 0) {
    return <p className="text-xs text-ink-faint">No outbound-enabled sending account.</p>;
  }

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="touchId" value={touchId} />
      <select name="sendingAccountId" defaultValue={usable[0]!.id} className="rounded-lg border border-line bg-paper px-2 py-1 text-xs text-ink">
        {usable.map((s) => (
          <option key={s.id} value={s.id}>
            {s.displayName}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary", className: "px-3 py-1 text-xs" })}>
        {pending ? "Sending…" : "Approve & Send"}
      </button>
      {state.error ? <p className="w-full text-xs text-red-700">{state.error}</p> : null}
    </form>
  );
}
