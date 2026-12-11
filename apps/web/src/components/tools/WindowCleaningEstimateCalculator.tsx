"use client";

import { useMemo, useState } from "react";
import type { AccessibilityLevel, WindowCleaningCharacteristics, WindowCleaningPricingRules } from "@tallyvis/types";
import { calculateWindowCleaningEstimate } from "@tallyvis/pricing";
import { windowCleaningDefaultPricingRules } from "@tallyvis/config";
import { buttonVariants } from "@tallyvis/ui";
import Link from "next/link";
import { track } from "@vercel/analytics";
import { SIGNUP_URL } from "@/lib/urls";

const ACCESSIBILITY_LEVELS: AccessibilityLevel[] = ["easy", "moderate", "difficult"];

const RATE_FIELDS: { key: keyof WindowCleaningPricingRules; label: string }[] = [
  { key: "basePrice", label: "Base price" },
  { key: "pricePerWindow", label: "Per window" },
  { key: "secondStorySurcharge", label: "Second-story surcharge" },
  { key: "screenCleaningPrice", label: "Per screen cleaned" },
  { key: "trackCleaningPrice", label: "Per track cleaned" },
  { key: "hardWaterTreatmentPrice", label: "Hard-water treatment" },
  { key: "interiorCleaningPrice", label: "Interior cleaning" },
  { key: "travelFee", label: "Travel / equipment fee" },
  { key: "minimumJobPrice", label: "Minimum job price" },
];

const INITIAL_CHARACTERISTICS: WindowCleaningCharacteristics = {
  vertical: "window-cleaning",
  windowCount: 18,
  windowType: "double-hung",
  paneCount: 0,
  stories: 1,
  screens: 0,
  tracks: 0,
  accessibility: "easy",
  condition: "good",
  hardWaterStaining: false,
  estimatedLaborHours: 0,
  interiorCleaning: false,
};

function NumberField({
  label,
  value,
  onChange,
  min = 0,
  prefix,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  prefix?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-ink">{label}</span>
      <div className="flex items-center gap-1 rounded-lg border border-line bg-paper px-3 py-2 focus-within:ring-2 focus-within:ring-accent-strong">
        {prefix ? <span className="text-sm text-ink-faint">{prefix}</span> : null}
        <input
          type="number"
          min={min}
          value={value}
          onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))}
          className="w-full bg-transparent text-sm text-ink focus-visible:outline-none"
        />
      </div>
    </label>
  );
}

/**
 * A free, adjustable pricing calculator — targets "window cleaning estimate
 * calculator" / "window cleaning pricing calculator" search intent. Reuses
 * `@tallyvis/pricing`'s real `calculateWindowCleaningEstimate` (the exact
 * function the product itself uses), so the math here is never a second,
 * divergent implementation. The rate card starts from
 * `windowCleaningDefaultPricingRules` — Tallyvis's own real default rate
 * card, not a fabricated industry-average figure — and is fully editable,
 * since this tool never claims to know a visitor's actual rates.
 */
export function WindowCleaningEstimateCalculator() {
  const [characteristics, setCharacteristics] = useState<WindowCleaningCharacteristics>(INITIAL_CHARACTERISTICS);
  const [rules, setRules] = useState<WindowCleaningPricingRules>(windowCleaningDefaultPricingRules);
  const [ratesOpen, setRatesOpen] = useState(false);

  const estimate = useMemo(() => calculateWindowCleaningEstimate(characteristics, rules, "high"), [characteristics, rules]);

  function setCharacteristic<K extends keyof WindowCleaningCharacteristics>(key: K, value: WindowCleaningCharacteristics[K]) {
    setCharacteristics((prev) => ({ ...prev, [key]: value }));
  }

  function setRate(key: keyof WindowCleaningPricingRules, value: number) {
    setRules((prev) => ({ ...prev, [key]: Math.max(0, value) }));
  }

  function setMultiplier(level: AccessibilityLevel, value: number) {
    setRules((prev) => ({
      ...prev,
      difficultyMultipliers: { ...prev.difficultyMultipliers, [level]: Math.max(0, value) },
    }));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-start">
      <div className="flex flex-col gap-6 rounded-2xl border border-line bg-paper p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <NumberField label="Number of windows" value={characteristics.windowCount} onChange={(v) => setCharacteristic("windowCount", v)} />
          <NumberField label="Stories" value={characteristics.stories} onChange={(v) => setCharacteristic("stories", v)} min={1} />
          <NumberField label="Screens to clean" value={characteristics.screens} onChange={(v) => setCharacteristic("screens", v)} />
          <NumberField label="Tracks to clean" value={characteristics.tracks} onChange={(v) => setCharacteristic("tracks", v)} />
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-ink">Access difficulty</span>
          <select
            value={characteristics.accessibility}
            onChange={(e) => setCharacteristic("accessibility", e.target.value as AccessibilityLevel)}
            className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          >
            {ACCESSIBILITY_LEVELS.map((level) => (
              <option key={level} value={level} className="capitalize">
                {level}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={characteristics.hardWaterStaining}
              onChange={(e) => setCharacteristic("hardWaterStaining", e.target.checked)}
              className="h-4 w-4 rounded border-line"
            />
            Hard-water staining present
          </label>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={characteristics.interiorCleaning}
              onChange={(e) => setCharacteristic("interiorCleaning", e.target.checked)}
              className="h-4 w-4 rounded border-line"
            />
            Interior cleaning included
          </label>
        </div>

        <div className="border-t border-line pt-4">
          <button
            type="button"
            onClick={() => setRatesOpen((prev) => !prev)}
            className="text-sm font-medium text-accent-strong hover:text-accent"
          >
            {ratesOpen ? "Hide" : "Customize"} the rates used &darr;
          </button>
          <p className="mt-1 text-xs text-ink-faint">
            Pre-filled with Tallyvis&rsquo;s own default starting rate card — edit any field to match your
            business&rsquo;s actual pricing.
          </p>

          {ratesOpen ? (
            <div className="mt-4 flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {RATE_FIELDS.map((field) => (
                  <NumberField
                    key={field.key}
                    label={field.label}
                    prefix="$"
                    value={rules[field.key] as number}
                    onChange={(v) => setRate(field.key, v)}
                  />
                ))}
              </div>
              <div>
                <p className="mb-2 text-sm font-medium text-ink">Difficulty multipliers</p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {ACCESSIBILITY_LEVELS.map((level) => (
                    <label key={level} className="flex flex-col gap-1">
                      <span className="text-xs font-medium capitalize text-ink-soft">{level}</span>
                      <div className="flex items-center gap-1 rounded-lg border border-line bg-paper px-3 py-2 focus-within:ring-2 focus-within:ring-accent-strong">
                        <input
                          type="number"
                          min={0}
                          step={0.05}
                          value={rules.difficultyMultipliers[level]}
                          onChange={(e) => setMultiplier(level, Number(e.target.value) || 0)}
                          className="w-full bg-transparent text-sm text-ink focus-visible:outline-none"
                        />
                        <span className="text-sm text-ink-faint">&times;</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-accent bg-accent-soft p-6">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.15em] text-accent-strong">
            Estimate
          </p>
          <ul className="mb-4 flex flex-col gap-1.5 text-sm text-ink-soft">
            {estimate.lineItems.map((item, index) => (
              <li key={`${item.label}-${index}`} className="flex justify-between gap-4">
                <span>{item.label}</span>
                <span className="font-mono">${item.amount.toFixed(2)}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between border-t border-accent/30 pt-4">
            <span className="text-sm font-medium text-ink">Total</span>
            <span className="text-3xl font-semibold tracking-tight text-ink">${estimate.total.toFixed(2)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper-alt p-6">
          <p className="text-sm font-medium text-ink">Doing this math by hand for every customer?</p>
          <p className="text-sm leading-relaxed text-ink-soft">
            Tallyvis counts the windows from customer-submitted photos automatically and runs them
            through pricing rules exactly like these — set once, applied the same way every time.
          </p>
          <Link
            href={SIGNUP_URL}
            onClick={() => track("calculator_signup_click")}
            className={buttonVariants({ variant: "highlight", className: "w-full justify-center" })}
          >
            Start free
          </Link>
          <Link href="/ai-window-cleaning-estimator" className="text-center text-sm font-medium text-accent-strong hover:text-accent">
            See how the AI estimator works &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
