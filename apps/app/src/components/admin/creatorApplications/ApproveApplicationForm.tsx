"use client";

import { useActionState, useState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import type { CreatorApplication } from "@tallyvis/api";
import { approveCreatorApplicationAction, type ApproveApplicationFormState } from "@/lib/creatorApplicationAdminActions";

const initialState: ApproveApplicationFormState = {};

const INPUT_CLASS =
  "rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";

/**
 * The one safe, explicit application -> real Founding Creator approval
 * (see docs/decisions/0043-creator-applications.md's "Approval
 * architecture" section). Reuses `createCreatorAdmin` entirely
 * unchanged — this form only collects the few fields that function
 * actually requires (a slug) beyond what the application already has.
 * The new creator is created in its normal default ("prospect") status;
 * activation, complimentary access, and business linking all still
 * happen afterward through the existing, unchanged `/admin/creators/[id]`
 * workflow.
 */
export function ApproveApplicationForm({ application }: { application: CreatorApplication }) {
  const [state, formAction, pending] = useActionState(approveCreatorApplicationAction, initialState);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="applicationId" value={application.id} />
      <p className="text-sm text-ink-soft">
        This creates a real Founding Creator record for{" "}
        <span className="font-medium text-ink">{application.creatorOrBrandName}</span> and links it to this
        application. It does <span className="font-medium text-ink">not</span> activate them, grant complimentary
        access, or do anything else — that still happens on the creator&rsquo;s own admin page afterward.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="slug" className="text-sm font-medium text-ink">
            Referral code
          </label>
          <input
            id="slug"
            name="slug"
            type="text"
            required
            placeholder="e.g. steveo"
            pattern="[a-z0-9][a-z0-9-]{1,31}"
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-medium text-ink">
            Name
          </label>
          <input id="name" name="name" type="text" defaultValue={application.creatorOrBrandName} className={INPUT_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="email" className="text-sm font-medium text-ink">
            Email
          </label>
          <input id="email" name="email" type="email" required defaultValue={application.email} className={INPUT_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="platform" className="text-sm font-medium text-ink">
            Primary platform
          </label>
          <input id="platform" name="platform" type="text" defaultValue={application.primaryPlatform} className={INPUT_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="profileUrl" className="text-sm font-medium text-ink">
            Profile URL
          </label>
          <input id="profileUrl" name="profileUrl" type="url" defaultValue={application.profileUrl} className={INPUT_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="adminNotes" className="text-sm font-medium text-ink">
            Internal notes <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <textarea id="adminNotes" name="adminNotes" rows={2} className={INPUT_CLASS} />
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm text-ink-soft">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-line"
        />
        I&rsquo;ve reviewed this application and I&rsquo;m ready to create their Founding Creator record.
      </label>

      {state.error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}

      <button type="submit" disabled={pending || !confirmed} className={buttonVariants({ variant: "primary", className: "self-start" })}>
        {pending ? "Approving…" : "Approve & create Founding Creator"}
      </button>
    </form>
  );
}
