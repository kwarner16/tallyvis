"use client";

import { useState } from "react";
import Link from "next/link";
import type { Business, PricingConfiguration } from "@tallyvis/types";
import { verticals, type VerticalKey, normalizeHexColor } from "@tallyvis/config";
import { buttonVariants, cn } from "@tallyvis/ui";
import {
  confirmBusinessInfoAction,
  confirmIndustryAction,
  confirmPricingAction,
  confirmEstimatorAction,
  confirmPublishedAction,
} from "@/lib/onboardingActions";
import { PricingPageClient } from "@/components/dashboard/PricingPageClient";
import type { OnboardingStatus } from "@tallyvis/api";
import type { ActionResult } from "@/lib/actionResult";

type Stage = "businessInfo" | "industry" | "pricing" | "estimator" | "published";

const STAGES: { key: Stage; label: string }[] = [
  { key: "businessInfo", label: "Business info" },
  { key: "industry", label: "Industry" },
  { key: "pricing", label: "Pricing" },
  { key: "estimator", label: "Estimator" },
  { key: "published", label: "Publish" },
];

function isStageComplete(status: OnboardingStatus, stage: Stage): boolean {
  if (stage === "businessInfo") return status.businessInfoConfirmed;
  if (stage === "industry") return status.industrySelected;
  if (stage === "pricing") return status.pricingConfirmed;
  if (stage === "estimator") return status.estimatorConfirmed;
  return status.published;
}

/**
 * TallyVis V2 Phase 4 (2026-12) — the self-service setup wizard. Steps
 * can only be reached in order (you can revisit a COMPLETED step, but
 * never jump past the first incomplete one) — not because of any
 * server-side restriction (every stage-confirm action is independent
 * and re-derives its own businessId from the session regardless of
 * what step the UI thinks it's on), but because confirming a LATER
 * step before an earlier one is even reviewed would defeat the point of
 * a guided setup. Each step action calls its own narrow Server Action
 * and advances locally on success — no full-page reload between steps.
 */
export function OnboardingWizard({
  business: initialBusiness,
  configuration,
  status: initialStatus,
  appOrigin,
}: {
  business: Business;
  configuration: PricingConfiguration;
  status: OnboardingStatus;
  appOrigin: string;
}) {
  const [business, setBusiness] = useState(initialBusiness);
  const [status, setStatus] = useState(initialStatus);
  const [activeStage, setActiveStage] = useState<Stage>(initialStatus.nextStage ?? "published");

  const furthestReachable = STAGES.findIndex((s) => s.key === (status.nextStage ?? "published"));

  function goTo(stage: Stage) {
    const index = STAGES.findIndex((s) => s.key === stage);
    if (index <= furthestReachable) setActiveStage(stage);
  }

  function handleAdvance(nextStatus: OnboardingStatus, fallback: Stage) {
    setStatus(nextStatus);
    setActiveStage(nextStatus.nextStage ?? fallback);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Set up your estimator</h1>
        <p className="text-ink-soft">
          About five minutes. Leave anytime — your progress is saved, and you can pick up right where
          you left off.
        </p>
        <Link href="/dashboard/feedback" className="text-xs font-medium text-accent-strong hover:underline">
          Stuck, or something not working? Get help →
        </Link>
      </div>

      <ol className="flex flex-wrap items-center gap-2" aria-label="Setup steps">
        {STAGES.map((s, i) => {
          const complete = isStageComplete(status, s.key);
          const reachable = i <= furthestReachable;
          return (
            <li key={s.key}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => goTo(s.key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                  activeStage === s.key
                    ? "border-accent-strong bg-accent-strong text-accent-foreground"
                    : complete
                      ? "border-accent bg-accent-soft text-accent-strong"
                      : reachable
                        ? "border-line bg-paper text-ink-soft hover:border-accent-strong"
                        : "border-line bg-paper text-ink-faint/60",
                )}
              >
                {complete ? "✓" : i + 1}. {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      {status.isComplete && activeStage === "published" ? (
        <SetupComplete business={business} appOrigin={appOrigin} />
      ) : null}

      {activeStage === "businessInfo" ? (
        <BusinessInfoStep
          business={business}
          onSaved={(b, s) => {
            setBusiness(b);
            handleAdvance(s, "industry");
          }}
        />
      ) : null}

      {activeStage === "industry" ? (
        <IndustryStep onConfirmed={(s) => handleAdvance(s, "pricing")} />
      ) : null}

      {activeStage === "pricing" ? (
        <div className="flex flex-col gap-4">
          <PricingPageClient initialConfiguration={configuration} />
          <ConfirmStageButton
            label="This pricing looks right — continue"
            action={confirmPricingAction}
            onConfirmed={(s) => handleAdvance(s, "estimator")}
          />
        </div>
      ) : null}

      {activeStage === "estimator" ? (
        <EstimatorStep
          business={business}
          appOrigin={appOrigin}
          onSaved={(b) => setBusiness(b)}
          onConfirmed={(s) => handleAdvance(s, "published")}
        />
      ) : null}

      {activeStage === "published" && !status.isComplete ? (
        <PublishStep business={business} appOrigin={appOrigin} onConfirmed={(s) => handleAdvance(s, "published")} />
      ) : null}
    </div>
  );
}

function ConfirmStageButton({
  label,
  action,
  onConfirmed,
}: {
  label: string;
  action: () => Promise<ActionResult<OnboardingStatus>>;
  onConfirmed: (status: OnboardingStatus) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setSaving(true);
    setError(null);
    const result = await action();
    if (result.ok) {
      onConfirmed(result.data);
    } else {
      setError(result.message);
    }
    setSaving(false);
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <button type="button" onClick={handleClick} disabled={saving} className={buttonVariants({ variant: "highlight" })}>
        {saving ? "Saving…" : label}
      </button>
    </div>
  );
}

function BusinessInfoStep({
  business,
  onSaved,
}: {
  business: Business;
  onSaved: (business: Business, status: OnboardingStatus) => void;
}) {
  const [form, setForm] = useState({
    name: business.name,
    email: business.email,
    phone: business.phone,
    serviceArea: business.serviceArea,
    websiteUrl: business.websiteUrl ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleContinue() {
    setSaving(true);
    setError(null);
    const result = await confirmBusinessInfoAction({
      name: form.name,
      email: form.email,
      phone: form.phone,
      serviceArea: form.serviceArea,
      logoUrl: business.logoUrl,
      brandColor: business.brandColor,
      websiteUrl: form.websiteUrl.trim() || undefined,
    });
    if (result.ok) {
      onSaved({ ...business, ...form, websiteUrl: form.websiteUrl.trim() || undefined }, result.data);
    } else {
      setError(result.message);
    }
    setSaving(false);
  }

  const FIELD_CLASS =
    "rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-6 sm:max-w-lg">
      <div>
        <h2 className="text-lg font-semibold text-ink">Tell us about your business</h2>
        <p className="text-sm text-ink-soft">Just what customers need to see on their estimate.</p>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">Business name</span>
        <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={FIELD_CLASS} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">Contact email</span>
        <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={FIELD_CLASS} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">
          Phone <span className="font-normal text-ink-faint">(recommended)</span>
        </span>
        <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={FIELD_CLASS} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">
          Service area <span className="font-normal text-ink-faint">(recommended)</span>
        </span>
        <input
          type="text"
          value={form.serviceArea}
          onChange={(e) => setForm({ ...form, serviceArea: e.target.value })}
          placeholder="e.g. Greater Springfield area"
          className={FIELD_CLASS}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">
          Website <span className="font-normal text-ink-faint">(optional)</span>
        </span>
        <input
          type="url"
          value={form.websiteUrl}
          onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
          placeholder="https://www.yourbusiness.com"
          className={FIELD_CLASS}
        />
      </label>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <button type="button" onClick={handleContinue} disabled={saving} className={buttonVariants({ variant: "highlight" })}>
        {saving ? "Saving…" : "Continue"}
      </button>
    </div>
  );
}

function IndustryStep({ onConfirmed }: { onConfirmed: (status: OnboardingStatus) => void }) {
  const active: VerticalKey[] = Object.keys(verticals).filter(
    (key) => verticals[key]?.status === "active",
  ) as VerticalKey[];
  const planned = Object.keys(verticals).filter((key) => verticals[key]?.status === "planned") as VerticalKey[];
  const [selected] = useState<VerticalKey>(active[0] ?? ("window-cleaning" as VerticalKey));

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-6 sm:max-w-lg">
      <div>
        <h2 className="text-lg font-semibold text-ink">Your industry</h2>
        <p className="text-sm text-ink-soft">What kind of estimates will your business create?</p>
      </div>
      <div className="flex flex-col gap-2">
        {active.map((key) => (
          <div
            key={key}
            className={cn(
              "rounded-xl border px-4 py-3 text-sm font-medium",
              selected === key ? "border-accent-strong bg-accent-soft text-ink" : "border-line text-ink",
            )}
          >
            {verticals[key]?.label}
          </div>
        ))}
        {planned.map((key) => (
          <div
            key={key}
            className="flex items-center justify-between rounded-xl border border-line bg-paper-alt px-4 py-3 text-sm text-ink-faint"
          >
            {verticals[key]?.label}
            <span className="rounded-full bg-paper px-2 py-0.5 text-xs">Coming soon</span>
          </div>
        ))}
      </div>
      <ConfirmStageButton label="Continue" action={confirmIndustryAction} onConfirmed={onConfirmed} />
    </div>
  );
}

function EstimatorStep({
  business,
  appOrigin,
  onSaved,
  onConfirmed,
}: {
  business: Business;
  appOrigin: string;
  onSaved: (business: Business) => void;
  onConfirmed: (status: OnboardingStatus) => void;
}) {
  const [logoUrl, setLogoUrl] = useState(business.logoUrl ?? "");
  const [brandColor, setBrandColor] = useState(business.brandColor ?? "");
  const isValidColor = normalizeHexColor(brandColor) !== null || brandColor.trim() === "";
  const previewUrl = `${appOrigin}/embed/${business.publicEmbedId}?preview=1`;

  async function handleSaveAndContinue() {
    const { updateBusinessAction } = await import("@/lib/businessActions");
    const result = await updateBusinessAction({
      name: business.name,
      email: business.email,
      phone: business.phone,
      serviceArea: business.serviceArea,
      logoUrl: logoUrl.trim() || undefined,
      brandColor: brandColor.trim() || undefined,
    });
    if (result.ok) onSaved(result.data);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-6 sm:max-w-lg">
        <div>
          <h2 className="text-lg font-semibold text-ink">Customize your estimator</h2>
          <p className="text-sm text-ink-soft">Your logo and brand color — optional, update anytime.</p>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-ink">Logo URL</span>
          <input
            type="url"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://..."
            className="rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-ink">Brand color</span>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : "#387B59"}
              onChange={(e) => setBrandColor(e.target.value)}
              className="h-10 w-14 rounded border border-line"
            />
            <input
              type="text"
              value={brandColor}
              onChange={(e) => setBrandColor(e.target.value)}
              placeholder="#387B59"
              className="flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
            />
          </div>
          {!isValidColor ? <span className="text-xs text-red-700">Enter a six-digit hex color, like #387B59.</span> : null}
        </label>
        <button type="button" onClick={handleSaveAndContinue} className={buttonVariants({ variant: "outline" })}>
          Save
        </button>
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Live preview</p>
        <div className="overflow-hidden rounded-xl border border-line">
          <iframe src={previewUrl} title="Estimator preview" className="h-[560px] w-full" />
        </div>
      </div>

      <ConfirmStageButton label="This looks right — continue" action={confirmEstimatorAction} onConfirmed={onConfirmed} />
    </div>
  );
}

function PublishStep({
  business,
  appOrigin,
  onConfirmed,
}: {
  business: Business;
  appOrigin: string;
  onConfirmed: (status: OnboardingStatus) => void;
}) {
  const [copied, setCopied] = useState(false);
  const hostedUrl = `${appOrigin}/embed/${business.publicEmbedId}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(hostedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable — the link is still selectable by hand.
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-6 sm:max-w-lg">
      <div>
        <h2 className="text-lg font-semibold text-ink">Publish your estimator</h2>
        <p className="text-sm text-ink-soft">
          Your estimator is already live at the link below — share it directly, or add it to your
          website.
        </p>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-paper-alt px-3 py-2">
        <code className="flex-1 truncate text-sm text-ink-soft">{hostedUrl}</code>
        <button type="button" onClick={handleCopy} className={buttonVariants({ variant: "outline", className: "shrink-0" })}>
          {copied ? "Copied!" : "Copy link"}
        </button>
      </div>
      <a href={hostedUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
        Open my estimator to try it
      </a>
      <Link href="/dashboard/website" className="text-sm font-medium text-accent-strong hover:underline">
        Want it on your own website? See installation instructions →
      </Link>
      <ConfirmStageButton label="Finish setup" action={confirmPublishedAction} onConfirmed={onConfirmed} />
    </div>
  );
}

function SetupComplete({ business, appOrigin }: { business: Business; appOrigin: string }) {
  const hostedUrl = `${appOrigin}/embed/${business.publicEmbedId}`;
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-accent bg-accent-soft p-6">
      <div>
        <h2 className="text-lg font-semibold text-accent-strong">You&rsquo;re all set up</h2>
        <p className="text-sm text-ink-soft">
          Your estimator is live at{" "}
          <a href={hostedUrl} target="_blank" rel="noreferrer" className="font-medium text-accent-strong hover:underline">
            {hostedUrl}
          </a>
          .
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/dashboard" className={buttonVariants({ variant: "highlight" })}>
          Go to dashboard
        </Link>
        <a href={hostedUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
          Try my estimator
        </a>
        <Link href="/dashboard/website" className={buttonVariants({ variant: "outline" })}>
          Install on my website
        </Link>
      </div>
    </div>
  );
}
