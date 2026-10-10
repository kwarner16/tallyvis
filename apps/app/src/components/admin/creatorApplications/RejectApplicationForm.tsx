"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { rejectCreatorApplicationAction, type RejectApplicationFormState } from "@/lib/creatorApplicationAdminActions";

const initialState: RejectApplicationFormState = {};

/** Rejecting keeps the application row for internal history — it is never deleted (see docs/decisions/0043-creator-applications.md's "Rejection" section). No automatic email is sent to the applicant in V1. */
export function RejectApplicationForm({ applicationId }: { applicationId: string }) {
  const [state, formAction, pending] = useActionState(rejectCreatorApplicationAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="applicationId" value={applicationId} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="rejectAdminNotes" className="text-sm font-medium text-ink">
          Internal note <span className="font-normal text-ink-faint">(optional, kept for internal history only)</span>
        </label>
        <textarea
          id="rejectAdminNotes"
          name="adminNotes"
          rows={2}
          className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
        />
      </div>

      {state.error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}

      <button type="submit" disabled={pending} className={buttonVariants({ variant: "destructive", className: "self-start" })}>
        {pending ? "Rejecting…" : "Reject application"}
      </button>
    </form>
  );
}
