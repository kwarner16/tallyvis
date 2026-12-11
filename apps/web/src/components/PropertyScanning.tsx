"use client";

import { useEffect, useRef, useState } from "react";
import { Container, SectionHeading } from "@tallyvis/ui";
import { AnalysisStatus } from "./analysis-demo/AnalysisStatus";
import { CustomerConfirmation } from "./analysis-demo/CustomerConfirmation";
import { JobCharacteristicsPanel } from "./analysis-demo/JobCharacteristicsPanel";
import { PricingBreakdown } from "./analysis-demo/PricingBreakdown";
import { PropertyScanningFrame } from "./analysis-demo/PropertyScanningFrame";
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
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 3:
 * Intelligent property scanning" (approved visualization concept A).
 * Replaces `SeeWhatTallyvisSees.tsx`. Same scripted demo data/sequence
 * (`analysis-demo/data.ts`, unchanged) and the same real result
 * components (`JobCharacteristicsPanel`/`CustomerConfirmation`/
 * `PricingBreakdown`, unchanged — still "light product interface"
 * surfaces, which is what makes them read as light-against-dark here
 * with zero extra styling work). What changed: the cartoon house is gone
 * (`PropertyScanningFrame`, not `PropertyComparison`+`PropertyPhoto`),
 * the sequence now runs once automatically on viewport entry instead of
 * requiring a click, and the "this overlay is illustrative" disclosure
 * is now ON-SCREEN next to the visual, not only a footnote — see
 * `PropertyScanningOverlay.tsx`'s comment for exactly why that's
 * required (the real AI pipeline returns no bounding-box data at all).
 */
export function PropertyScanning() {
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

  // Run once, automatically, the first time the section enters the
  // viewport — the brief's required behavior for every scripted demo
  // sequence on this page ("should play once when entering the
  // viewport"). A manual "Replay" affordance (below) remains available
  // afterward; this effect never re-triggers itself.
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

  const revealedIds = new Set(
    ANALYSIS_STEPS.slice(0, stepIndex + 1).flatMap((s) => s.revealDetectionIds ?? []),
  );
  const revealedCharacteristics = new Set<CharacteristicKey>(
    ANALYSIS_STEPS.slice(0, stepIndex + 1).flatMap((s) => s.revealCharacteristics ?? []),
  );
  const revealStoryMarker = ANALYSIS_STEPS.slice(0, stepIndex + 1).some((s) => s.revealStoryMarker);
  const currentStatus = stepIndex >= 0 ? (ANALYSIS_STEPS[stepIndex]?.status ?? null) : null;
  const isRunning = stage === "analyzing";
  const isDone = stage === "estimate-ready";

  const displayCharacteristics = customerConfirmed
    ? DEMO_CHARACTERISTICS
    : { ...DEMO_CHARACTERISTICS, windowCount: DEMO_DETECTED_WINDOW_COUNT };
  const displayConfidence = customerConfirmed ? DEMO_CONFIDENCE_CONFIRMED : DEMO_CONFIDENCE;

  return (
    <section id="property-scanning" ref={sectionRef} className="bg-graphite py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Intelligent property scanning"
          heading="More than a photograph."
          description="A customer-submitted photo becomes structured job information — windows, stories, screens, access, and condition — before your pricing rules ever see it."
        />

        <div className="grid gap-8 lg:grid-cols-5 lg:gap-10">
          <div className="flex flex-col gap-4 lg:col-span-3">
            <PropertyScanningFrame
              revealedIds={revealedIds}
              revealStoryMarker={revealStoryMarker}
              running={isRunning}
            />

            <p className="text-xs text-silver">
              Illustrative detection overlay &mdash; TallyVis&rsquo;s AI reports window counts and
              characteristics, not raw pixel coordinates. The boxes above are a visualization, not a
              screenshot of model output.
            </p>

            <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
              <AnalysisStatus status={currentStatus} stage={stage} />
              {isDone ? (
                <button
                  type="button"
                  onClick={handleAnalyze}
                  className="rounded-lg border border-dark-line-strong px-4 py-2 text-sm font-medium text-white transition-colors hover:border-silver focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-graphite"
                >
                  Replay
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:col-span-2">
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

        <p className="text-xs text-silver">
          Demo data for illustration &mdash; not a real customer submission. Every real estimate
          goes through a human confirmation step before it reaches a business.
        </p>
      </Container>
    </section>
  );
}
