import type { AccessibilityLevel, WindowCleaningPricingRules } from "@tallyvis/types";
import { buttonVariants } from "@tallyvis/ui";

const PRICE_FIELDS: { key: keyof WindowCleaningPricingRules; label: string; hint: string }[] = [
  { key: "basePrice", label: "Base price", hint: "Charged on every job, no matter the size." },
  { key: "pricePerWindow", label: "Per window", hint: "Multiplied by how many windows Tallyvis counts." },
  {
    key: "secondStorySurcharge",
    label: "Second-story surcharge",
    hint: "Added once, only if the home has 2+ stories.",
  },
  { key: "screenCleaningPrice", label: "Screen cleaning", hint: "Multiplied by how many screens are cleaned." },
  { key: "trackCleaningPrice", label: "Track cleaning", hint: "Multiplied by how many tracks are cleaned." },
  {
    key: "hardWaterTreatmentPrice",
    label: "Hard-water treatment",
    hint: "Added only if hard-water staining is detected.",
  },
  {
    key: "interiorCleaningPrice",
    label: "Interior cleaning",
    hint: "Added only if the customer requests interior cleaning.",
  },
  { key: "travelFee", label: "Travel / equipment fee", hint: "Added to every job, regardless of size." },
  { key: "minimumJobPrice", label: "Minimum job", hint: "The lowest price any job can come out to." },
];

export interface PricingRulesFormProps {
  rules: WindowCleaningPricingRules;
  onChange: (rules: WindowCleaningPricingRules) => void;
  onSave: () => void;
  dirty: boolean;
  /** Validation errors from `@tallyvis/pricing`'s `validatePricingRules` — empty when the current rules are valid. */
  errors: string[];
}

export function PricingRulesForm({ rules, onChange, onSave, dirty, errors }: PricingRulesFormProps) {
  function setPrice(key: keyof WindowCleaningPricingRules, value: number) {
    onChange({ ...rules, [key]: Math.max(0, value) });
  }

  function setMultiplier(level: AccessibilityLevel, value: number) {
    onChange({
      ...rules,
      difficultyMultipliers: { ...rules.difficultyMultipliers, [level]: Math.max(0, value) },
    });
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border border-line bg-paper p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PRICE_FIELDS.map((field) => (
          <label key={field.key} className="flex flex-col gap-1">
            <span className="text-sm font-medium text-ink">{field.label}</span>
            <div className="flex items-center gap-1 rounded-lg border border-line bg-paper px-3 py-2 focus-within:ring-2 focus-within:ring-accent-strong">
              <span className="text-sm text-ink-faint">$</span>
              <input
                type="number"
                min={0}
                value={rules[field.key] as number}
                onChange={(e) => setPrice(field.key, Number(e.target.value) || 0)}
                className="w-full bg-transparent text-sm text-ink focus-visible:outline-none"
              />
            </div>
            <span className="text-xs text-ink-faint">{field.hint}</span>
          </label>
        ))}
      </div>

      <div>
        <p className="text-sm font-medium text-ink">Difficulty multipliers</p>
        <p className="mb-3 text-xs text-ink-faint">
          Multiplies the subtotal based on how hard Tallyvis judges the property to access — 1.0
          means no change. Unsure? The defaults (1.0 / 1.15 / 1.35) are a reasonable starting point.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(["easy", "moderate", "difficult"] as const).map((level) => (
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

      {errors.length > 0 ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-medium">Fix the following before saving:</p>
          <ul className="mt-1.5 list-disc pl-4">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex items-center gap-3 border-t border-line pt-4">
        <button
          type="button"
          onClick={onSave}
          disabled={!dirty || errors.length > 0}
          className={buttonVariants({ variant: "primary" })}
        >
          Save pricing rules
        </button>
        {dirty && errors.length === 0 ? (
          <span className="text-xs text-ink-faint">Unsaved changes</span>
        ) : null}
      </div>
    </div>
  );
}
