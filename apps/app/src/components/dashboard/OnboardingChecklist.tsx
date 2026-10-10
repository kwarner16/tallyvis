"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@tallyvis/ui";

export interface OnboardingChecklistItem {
  key: string;
  label: string;
  href: string;
  done: boolean;
  /** Shown as a one-line explainer under the label — only used for `required` items, kept short so this never turns into a wall of text. */
  description?: string;
}

/**
 * Phase 14 — a lightweight, dismissible-for-this-visit onboarding
 * checklist (see docs/decisions/0016-onboarding-billing-embed.md).
 * Reworked (see docs/decisions/0047-self-serve-activation-foundation.md's
 * "Phase 2" addendum) to separate the two steps that actually demonstrate
 * TallyVis working (`required` — install + test, the same two signals
 * `services/activation.ts`'s `isActivated` reads) from everything else
 * (`optional` — plan, pricing, branding), which a business can do anytime
 * and should never feel blocked on. Every `done` state is computed
 * server-side from real data — never a client-side flag a business could
 * get out of sync with reality. Dismissing hides it for this browser
 * session only (sessionStorage), and it never blocks any dashboard page.
 */
export function OnboardingChecklist({
  requiredItems,
  optionalItems,
}: {
  requiredItems: OnboardingChecklistItem[];
  optionalItems: OnboardingChecklistItem[];
}) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem("tallyvis-onboarding-dismissed") === "1";
    } catch {
      return false;
    }
  });

  const isActivated = requiredItems.every((item) => item.done);
  if (dismissed || isActivated) return null;

  function dismiss() {
    setDismissed(true);
    try {
      sessionStorage.setItem("tallyvis-onboarding-dismissed", "1");
    } catch {
      // Not fatal — it'll just show again next session.
    }
  }

  const doneCount = requiredItems.filter((item) => item.done).length;

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink">
          Get your estimator live — {doneCount} of {requiredItems.length} done
        </p>
        <button type="button" onClick={dismiss} className="text-xs text-ink-faint hover:text-ink-soft">
          Dismiss
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {requiredItems.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              className={cn(
                "flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-paper-alt",
                item.done ? "text-ink-faint" : "text-ink",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px]",
                  item.done ? "border-accent-strong bg-accent-strong text-paper" : "border-line",
                )}
              >
                {item.done ? "✓" : ""}
              </span>
              <span className="flex flex-col">
                <span className={item.done ? "line-through" : undefined}>{item.label}</span>
                {item.description && !item.done ? (
                  <span className="text-xs text-ink-faint">{item.description}</span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {optionalItems.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t border-line pt-3">
          <p className="text-xs font-medium text-ink-faint">Optional — customize anytime</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {optionalItems.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="text-xs text-ink-faint underline-offset-2 hover:text-ink-soft hover:underline"
                >
                  {item.done ? "✓ " : ""}
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
