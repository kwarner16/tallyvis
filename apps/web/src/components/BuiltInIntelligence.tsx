"use client";

import { useEffect, useRef, useState } from "react";
import { Container, SectionHeading } from "@tallyvis/ui";
import { AnalysisStatus } from "./analysis-demo/AnalysisStatus";
import { CustomerConfirmation } from "./analysis-demo/CustomerConfirmation";
import { JobCharacteristicsPanel } from "./analysis-demo/JobCharacteristicsPanel";
import { PricingBreakdown } from "./analysis-demo/PricingBreakdown";
import {
  ANALYSIS_STEPS,
  DEMO_CHARACTERISTICS,
  DEMO_CONFIDENCE,
  DEMO_CONFIDENCE_CONFIRMED,
  DEMO_DETECTED_WINDOW_COUNT,
  LAST_STEP_INDEX,
} from "./analysis-demo/data";
import type { AnalysisStage, CharacteristicKey } from "./analysis-demo/types";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — "Section 4:
 * Built-in intelligence," replacing `PropertyScanning.tsx` entirely per
 * the owner's explicit request to remove the dedicated house-scanning
 * visualization without substituting another house illustration. No
 * photo, placeholder, blueprint, or facade of any kind appears here.
 *
 * Reuses the EXACT same scripted demo data/sequence and the EXACT same
 * real result components as the retired section
 * (`JobCharacteristicsPanel`/`CustomerConfirmation`/`PricingBreakdown`,
 * `analysis-demo/data.ts` — all unchanged) — only the visual frame
 * changed, from "photo + detection overlay" to "a software pipeline."
 * This is a software-interface demonstration now, not an image-analysis
 * one, which also resolves the previous section's own caveat (the real
 * AI pipeline never returns bounding boxes) by never implying pixel-level
 * detection in the first place.
 *
 * Explicitly distinguishes customer-provided input (the "You told us"
 * pill — vertical/service selection is a guided question, not AI
 * output) from AI-derived characteristics (the panel below it) — the
 * brief's own explicit requirement, and something the retired section
 * never called out this clearly.
 */
const PIPELINE_STAGES = [
  { key: "input", label: "Info" },
  { key: "analyzing", label: "Analysis" },
  { key: "characteristics", label: "Characteristics" },
  { key: "pricing", label: "Pricing rules" },
  { key: "estimate", label: "Estimate" },
] as const;

export function BuiltInIntelligence() {
  const [stage, setStage] = useState<AnalysisStage>("idle");
  const [stepIndex, setStepIndex] = useState(-1);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const sectionRef = useRef<HTMLDivElement>(null);
  const hasRunRef = useRef(false);

  function clearTimers() {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }

  useEffect(() => clearTimers, []);

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function runFullSequence() {
    clearTimers();
    setStepIndex(-1);
    setCustomerConfirmed(false);
    setStage("analyzing");
    ANALYSIS_STEPS.forEach((step, i) => {
      const timer = setTimeout(() => {
        setStepIndex(i);
        if (i === LAST_STEP_INDEX - 1) setStage("analyzed");
        if (i === LAST_STEP_INDEX) setStage("estimate-ready");
      }, step.atMs);
      timersRef.current.push(timer);
    });
  }

  function jumpToEnd() {
    clearTimers();
    setStepIndex(LAST_STEP_INDEX);
    setCustomerConfirmed(false);
    setStage("estimate-ready");
  }

  function handleAnalyze() {
    if (prefersReducedMotion()) jumpToEnd();
    else runFullSequence();
  }

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !hasRunRef.current) {
            hasRunRef.current = true;
            handleAnalyze();
            observer.disconnect();
          }
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const revealedCharacteristics = new Set<CharacteristicKey>(
    ANALYSIS_STEPS.slice(0, stepIndex + 1).flatMap((s) => s.revealCharacteristics ?? []),
  );
  const currentStatus = stepIndex >= 0 ? (ANALYSIS_STEPS[stepIndex]?.status ?? null) : null;
  const isDone = stage === "estimate-ready";

  const displayCharacteristics = customerConfirmed
    ? DEMO_CHARACTERISTICS
    : { ...DEMO_CHARACTERISTICS, windowCount: DEMO_DETECTED_WINDOW_COUNT };
  const displayConfidence = customerConfirmed ? DEMO_CONFIDENCE_CONFIRMED : DEMO_CONFIDENCE;

  // Which pipeline stage is "current," for the small stage tracker above
  // the panels — purely illustrative of where the sequence is, not a
  // second source of truth (stage/stepIndex above remain authoritative).
  const activeStageIndex =
    stage === "idle"
      ? -1
      : stage === "analyzing"
        ? 1
        : revealedCharacteristics.size > 0 && !isDone
          ? 2
          : isDone
            ? 4
            : 0;

  return (
    <section id="built-in-intelligence" ref={sectionRef} className="bg-paper py-24">
      <Container className="flex flex-col gap-10">
        <SectionHeading
          eyebrow="Built-in intelligence"
          heading="From information to answers."
          description="The information a customer gives you becomes structured job characteristics, priced by your own rules — shown here as the real software pipeline it actually is."
        />

        <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
          {PIPELINE_STAGES.map((item, i) => (
            <div key={item.key} className="flex items-center gap-2">
              <span
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  i <= activeStageIndex
                    ? "border-accent bg-accent-soft text-accent-strong"
                    : "border-line bg-paper text-ink-faint"
                }`}
              >
                {item.label}
              </span>
              {i < PIPELINE_STAGES.length - 1 ? (
                <span className="text-ink-faint">&rarr;</span>
              ) : null}
            </div>
          ))}
        </div>

        <div className="grid gap-8 lg:grid-cols-5 lg:gap-10">
          <div className="flex flex-col gap-4 lg:col-span-2">
            <div className="rounded-2xl border border-line bg-paper-alt p-5">
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.15em] text-ink-faint">
                You told us
              </p>
              <span className="inline-flex w-fit items-center rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-medium text-ink">
                Service: Window cleaning
              </span>
              <p className="mt-3 text-xs text-ink-soft">
                A few photos and guided questions — not an estimator-wide questionnaire.
              </p>
            </div>

            <div className="flex min-h-9 flex-wrap items-center gap-3">
              <AnalysisStatus status={currentStatus} stage={stage} />
              {isDone ? (
                <button
                  type="button"
                  onClick={handleAnalyze}
                  className="rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2"
                >
                  Replay
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:col-span-3">
            <JobCharacteristicsPanel
              characteristics={displayCharacteristics}
              revealed={revealedCharacteristics}
            />

            {isDone ? (
              <>
                <CustomerConfirmation
                  detectedCount={DEMO_DETECTED_WINDOW_COUNT}
                  confirmedCount={DEMO_CHARACTERISTICS.windowCount}
                  confirmed={customerConfirmed}
                  onConfirm={() => setCustomerConfirmed(true)}
                />
                <PricingBreakdown
                  characteristics={displayCharacteristics}
                  confidence={displayConfidence}
                />
              </>
            ) : null}
          </div>
        </div>

        <p className="text-xs text-ink-faint">
          Demo data for illustration &mdash; not a real customer submission. TallyVis identifies
          characteristics from photos; it never sets the price. Every real estimate goes through a
          human confirmation step before it reaches a business.
        </p>
      </Container>
    </section>
  );
}
