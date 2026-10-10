"use client";

import { useActionState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { CREATOR_APPLICATION_PLATFORMS } from "@tallyvis/config";
import { submitCreatorApplicationAction, type CreatorApplicationFormState } from "@/lib/creatorApplicationPublicActions";

const initialState: CreatorApplicationFormState = {};

const INPUT_CLASS =
  "rounded-lg border border-line bg-paper px-4 py-2.5 text-sm text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";
const LABEL_CLASS = "text-sm font-medium text-ink";

/** The public `/creators/join` application form — see docs/decisions/0043-creator-applications.md. Submission only ever creates a `creator_applications` row for Kyle to review; nothing here creates a creator, grants access, or implies acceptance. */
export function CreatorApplicationForm() {
  const [state, formAction, pending] = useActionState(submitCreatorApplicationAction, initialState);

  if (state.submitted) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-2xl border border-line bg-paper-alt px-6 py-10 text-center">
        <p className="text-lg font-semibold text-ink">Application received.</p>
        <p className="text-sm text-ink-soft">
          Thanks for your interest in becoming a TallyVis Founding Creator. We&rsquo;ll review your application and
          contact you at the email you provided if we&rsquo;d like to move forward.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="name" className={LABEL_CLASS}>
            Name
          </label>
          <input id="name" name="name" type="text" required autoComplete="name" maxLength={200} className={INPUT_CLASS} />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="email" className={LABEL_CLASS}>
            Email
          </label>
          <input id="email" name="email" type="email" required autoComplete="email" className={INPUT_CLASS} />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="creatorOrBrandName" className={LABEL_CLASS}>
            Creator / channel / business name
          </label>
          <input id="creatorOrBrandName" name="creatorOrBrandName" type="text" required maxLength={200} className={INPUT_CLASS} />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="primaryPlatform" className={LABEL_CLASS}>
            Primary platform
          </label>
          <select id="primaryPlatform" name="primaryPlatform" required defaultValue="" className={INPUT_CLASS}>
            <option value="" disabled>
              Choose a platform
            </option>
            {CREATOR_APPLICATION_PLATFORMS.map((platform) => (
              <option key={platform} value={platform}>
                {platform}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="profileUrl" className={LABEL_CLASS}>
            Profile URL
          </label>
          <input
            id="profileUrl"
            name="profileUrl"
            type="url"
            required
            placeholder="https://..."
            maxLength={500}
            className={INPUT_CLASS}
          />
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="contentDescription" className={LABEL_CLASS}>
            What kind of content do you make?
          </label>
          <textarea
            id="contentDescription"
            name="contentDescription"
            required
            rows={3}
            maxLength={4000}
            placeholder="Who do you reach, and what do you create?"
            className={INPUT_CLASS}
          />
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="otherPlatformUrls" className={LABEL_CLASS}>
            Other social/profile URLs <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <textarea
            id="otherPlatformUrls"
            name="otherPlatformUrls"
            rows={2}
            maxLength={2000}
            placeholder="One per line, or comma-separated"
            className={INPUT_CLASS}
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="followersApprox" className={LABEL_CLASS}>
            Approximate follower/audience size <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <input id="followersApprox" name="followersApprox" type="text" placeholder="e.g. 42K" maxLength={20} className={INPUT_CLASS} />
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="whyJoin" className={LABEL_CLASS}>
            Why are you interested in becoming a TallyVis Founding Creator? <span className="font-normal text-ink-faint">(optional)</span>
          </label>
          <textarea id="whyJoin" name="whyJoin" rows={3} maxLength={4000} className={INPUT_CLASS} />
        </div>
      </div>

      {/* Honeypot — hidden from sighted and screen-reader users. */}
      <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-0 w-0 overflow-hidden">
        <label htmlFor="company">Company</label>
        <input id="company" name="company" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      {state.error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}

      <p className="text-xs text-ink-faint">
        Submitting an application does not automatically grant TallyVis access, an affiliate link, or acceptance into
        the program. Kyle reviews every application personally — acceptance is not guaranteed, and Founding Creator
        availability may be limited.
      </p>

      <button type="submit" disabled={pending} className={buttonVariants({ variant: "primary", className: "w-full sm:w-auto sm:self-start" })}>
        {pending ? "Submitting…" : "Submit application"}
      </button>
    </form>
  );
}
