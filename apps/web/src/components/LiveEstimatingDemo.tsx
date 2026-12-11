"use client";

import { useMemo, useState } from "react";
import type { AccessibilityLevel, WindowCleaningCharacteristics } from "@tallyvis/types";
import { calculateWindowCleaningEstimate } from "@tallyvis/pricing";
import { windowCleaningDefaultPricingRules } from "@tallyvis/config";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 4: Live
 * estimating engine," embedded directly on the homepage (a separate,
 * more complete tool already exists at
 * `/tools/window-cleaning-estimate-calculator` for a visitor who wants to
 * customize every rate; this is the compact homepage version — fewer
 * inputs, no "customize rates" panel, same real engine underneath).
 *
 * Calls `@tallyvis/pricing`'s actual `calculateWindowCleaningEstimate`
 * against `windowCleaningDefaultPricingRules` — the same function and the
 * same real default rate card the product itself uses — never a second,
 * disconnected marketing-only pricing formula that could drift from
 * checkout math. No account, no AI provider call, no persisted data:
 * purely a client-side calculation over local component state.
 *
 * "Service type" has exactly one real option today (window cleaning) —
 * shown as a fixed, non-interactive pill rather than a dropdown with a
 * single choice, and explicitly labeled "More industries coming soon"
 * rather than left to imply other services are already selectable.
 */

const ACCESS_LEVELS: { value: AccessibilityLevel; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "moderate", label: "Moderate" },
  { value: "difficult", label: "Difficult" },
];

const INITIAL: WindowCleaningCharacteristics = {
  vertical: "window-cleaning",
  windowCount: 12,
  windowType: "double-hung",
  paneCount: 0,
  stories: 1,
  screens: 2,
  tracks: 0,
  accessibility: "easy",
  condition: "good",
  hardWaterStaining: false,
  estimatedLaborHours: 0,
  interiorCleaning: false,
};

export function LiveEstimatingDemo() {
  const [characteristics, setCharacteristics] = useState(INITIAL);
  const estimate = useMemo(
    () =>
      calculateWindowCleaningEstimate(characteristics, windowCleaningDefaultPricingRules, "high"),
    [characteristics],
  );

  function update<K extends keyof WindowCleaningCharacteristics>(
    key: K,
    value: WindowCleaningCharacteristics[K],
  ) {
    setCharacteristics((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="grid gap-5 rounded-2xl border border-line bg-paper p-6 sm:grid-cols-2">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="rounded-full border border-accent bg-accent-soft px-3 py-1 text-xs font-medium text-accent-strong">
            Window cleaning
          </span>
          <span className="text-xs text-ink-faint">More industries coming soon</span>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-center justify-between text-sm font-medium text-ink">
            Windows <span className="font-mono text-ink-soft">{characteristics.windowCount}</span>
          </span>
          <input
            type="range"
            min={1}
            max={60}
            value={characteristics.windowCount}
            onChange={(e) => update("windowCount", Number(e.target.value))}
            className="accent-accent-strong"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-center justify-between text-sm font-medium text-ink">
            Stories <span className="font-mono text-ink-soft">{characteristics.stories}</span>
          </span>
          <input
            type="range"
            min={1}
            max={3}
            value={characteristics.stories}
            onChange={(e) => update("stories", Number(e.target.value))}
            className="accent-accent-strong"
          />
        </label>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-ink">Access</legend>
          <div className="flex gap-2">
            {ACCESS_LEVELS.map((level) => (
              <button
                key={level.value}
                type="button"
                onClick={() => update("accessibility", level.value)}
                aria-pressed={characteristics.accessibility === level.value}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2 ${
                  characteristics.accessibility === level.value
                    ? "border-accent-strong bg-accent-soft text-accent-strong"
                    : "border-line bg-paper text-ink-soft hover:border-ink-faint"
                }`}
              >
                {level.label}
              </button>
            ))}
          </div>
        </fieldset>

        <p className="text-xs text-ink-faint">
          Sample rates shown &mdash; every TallyVis business sets its own.
        </p>
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-accent bg-accent-soft p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-accent-strong">
            Preliminary estimate
          </p>
          <p
            key={estimate.total}
            className="mt-2 text-4xl font-semibold tracking-tight text-ink"
            style={{ animation: "fade-in 0.25s ease-out" }}
          >
            ${estimate.total.toFixed(0)}
          </p>
        </div>
        <ul className="mt-4 flex flex-col gap-1 text-xs text-ink-soft">
          {estimate.lineItems.slice(0, 4).map((item) => (
            <li key={item.label} className="flex justify-between gap-3">
              <span>{item.label}</span>
              <span className="font-mono">${item.amount.toFixed(2)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
