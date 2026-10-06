"use client";

import { useState } from "react";
import type { PricingConfiguration, WindowCleaningPricingRules } from "@tallyvis/types";
import { validatePricingRules } from "@tallyvis/pricing";
import { savePricingRulesAction } from "@/lib/pricingActions";
import { PricingRulesForm } from "@/components/dashboard/PricingRulesForm";
import { PricingPreviewTool } from "@/components/dashboard/PricingPreviewTool";

function formatEffectiveDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function PricingPageClient({ initialConfiguration }: { initialConfiguration: PricingConfiguration }) {
  const [configuration, setConfiguration] = useState(initialConfiguration);
  const [savedRules, setSavedRules] = useState(initialConfiguration.rules);
  const [justSavedVersion, setJustSavedVersion] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const rules = configuration.rules;
  const dirty = JSON.stringify(rules) !== JSON.stringify(savedRules);
  const validation = validatePricingRules(rules);

  function setRules(nextRules: WindowCleaningPricingRules) {
    setConfiguration((current) => ({ ...current, rules: nextRules }));
    setJustSavedVersion(null);
    setSaveError(null);
  }

  async function handleSave() {
    if (!validation.valid) return;
    setSaving(true);
    const result = await savePricingRulesAction(rules);
    if (result.ok) {
      setSavedRules(result.data.rules);
      setConfiguration(result.data);
      setJustSavedVersion(result.data.version);
      setSaveError(null);
      setTimeout(() => setJustSavedVersion(null), 2500);
    } else {
      setSaveError(result.message);
    }
    setSaving(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Your pricing rules
        </h1>
        <p className="text-ink-soft">
          Tallyvis uses these rules to turn job characteristics into estimates.
        </p>
      </div>

      <div className="rounded-lg border border-line bg-paper-alt px-4 py-3 text-sm text-ink-soft" data-tour="pricing-explainer">
        <span className="font-medium text-ink">What Tallyvis does:</span> identifies what the job
        involves. <span className="font-medium text-ink">What you control:</span> what that work is
        worth to your business. Tallyvis applies your rules consistently — it never decides pricing
        on its own.
      </div>

      {configuration.version === 1 ? (
        <div className="rounded-lg border border-accent bg-accent-soft px-4 py-3 text-sm text-accent-strong">
          You&rsquo;re started with recommended window-cleaning pricing, ready to use right now —
          your estimator will already calculate real prices with it. Customize anything below, or
          come back to it anytime.
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded-2xl border border-line bg-paper px-5 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            Current configuration
          </p>
          <p className="mt-1 text-sm font-medium text-ink">
            Version {configuration.version}
            <span className="font-normal text-ink-faint">
              {" "}
              &middot; active since {formatEffectiveDate(configuration.effectiveAt)}
            </span>
          </p>
        </div>
        <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent-strong">
          Active
        </span>
      </div>

      {justSavedVersion !== null ? (
        <p className="rounded-lg border border-accent bg-accent-soft px-4 py-2.5 text-sm text-accent-strong">
          Saved as version {justSavedVersion}. New estimates — including the customer estimator —
          use this configuration; quotes already created keep the pricing they were calculated
          with.
        </p>
      ) : null}

      {saveError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {saveError}
        </p>
      ) : null}

      <PricingRulesForm
        rules={rules}
        onChange={setRules}
        onSave={handleSave}
        dirty={dirty && !saving}
        errors={validation.errors}
      />

      <PricingPreviewTool configuration={configuration} />
    </div>
  );
}
