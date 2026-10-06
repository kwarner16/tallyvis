"use client";

import { useActionState } from "react";
import Link from "next/link";
import { buttonVariants } from "@tallyvis/ui";
import { linkLeadToBusinessAction, convertLeadToCreatorAction, type FormActionState } from "@/lib/growthAdminActions";

const initialState: FormActionState = {};

/**
 * Autonomous Growth Engine, Phase 1 (ADR 0046 adjustment #9) — a sales
 * lead only ever LINKS to an existing Business (Growth Engine never
 * creates one); a creator lead reuses the existing Founding Creator
 * creation flow unchanged. These stay two separate, explicit actions.
 */
export function LinkOrConvertForm({ leadId, leadType, alreadyConverted }: { leadId: string; leadType: string; alreadyConverted: boolean }) {
  const [linkState, linkAction, linkPending] = useActionState(linkLeadToBusinessAction, initialState);
  const [convertState, convertAction, convertPending] = useActionState(convertLeadToCreatorAction, initialState);

  if (alreadyConverted) return <p className="text-sm text-ink-soft">This lead has already been converted.</p>;

  if (leadType === "sales") {
    return (
      <form action={linkAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="leadId" value={leadId} />
        <div className="flex flex-col gap-1">
          <label className="text-xs text-ink-faint">
            Business ID (find it on <Link href="/admin/businesses" className="underline">Businesses</Link>)
          </label>
          <input name="businessId" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
        </div>
        <button type="submit" disabled={linkPending} className={buttonVariants({ variant: "primary" })}>
          {linkPending ? "Linking…" : "Link to business"}
        </button>
        {linkState.error ? <p className="w-full text-sm text-red-700">{linkState.error}</p> : null}
      </form>
    );
  }

  return (
    <form action={convertAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <input name="slug" placeholder="referral-code" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="email" type="email" placeholder="creator email" required className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <input name="name" placeholder="Display name (optional)" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink" />
      <button type="submit" disabled={convertPending} className={buttonVariants({ variant: "primary" })}>
        {convertPending ? "Converting…" : "Convert to Founding Creator"}
      </button>
      {convertState.error ? <p className="w-full text-sm text-red-700">{convertState.error}</p> : null}
    </form>
  );
}
