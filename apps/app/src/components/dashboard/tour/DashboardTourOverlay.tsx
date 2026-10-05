"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DASHBOARD_TOUR_STEPS } from "@/lib/dashboardTour/steps";
import { isFirstStep, isLastStep, progressLabel, type TourState } from "@/lib/dashboardTour/tourState";
import { TourCard } from "./TourCard";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** How long to keep polling for a step's target element before giving up and falling back to a centered card — generous enough for a slow data fetch on the destination page, short enough that a genuinely missing target (a renamed selector) fails visibly during development rather than hanging silently. */
const TARGET_WAIT_TIMEOUT_MS = 4000;
const POLL_INTERVAL_MS = 150;
/** Mirrors DashboardShell's own desktop-sidebar breakpoint (see that component's `lg:` classes) so the tour's "desktop popover vs. mobile sheet" split matches the layout the user is actually looking at. */
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";
const VIEWPORT_MARGIN = 16;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window === "undefined" || window.matchMedia(DESKTOP_MEDIA_QUERY).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

function readRect(el: Element): TargetRect {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * Finds and tracks a step's target element once the tour has navigated to
 * its route. Returns `null` while still on the wrong route or still
 * waiting, and `"missing"` if the selector never resolves within the
 * timeout (a renamed/removed `data-tour` attribute, or a page that failed
 * to load) — the caller falls back to a plain centered card rather than
 * ever getting stuck.
 */
function useTourTarget(selector: string | null, onRoute: boolean, reducedMotion: boolean): TargetRect | "missing" | null {
  const [discovered, setDiscovered] = useState<TargetRect | "missing" | null>(null);

  useEffect(() => {
    if (!onRoute || !selector) return;

    const targetSelector = selector;
    let cancelled = false;
    let elapsed = 0;

    function poll() {
      if (cancelled) return;
      const el = document.querySelector(targetSelector);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
        window.setTimeout(() => {
          if (cancelled) return;
          setDiscovered(readRect(el));
        }, reducedMotion ? 0 : 300);
        return;
      }
      elapsed += POLL_INTERVAL_MS;
      if (elapsed >= TARGET_WAIT_TIMEOUT_MS) {
        setDiscovered("missing");
        return;
      }
      window.setTimeout(poll, POLL_INTERVAL_MS);
    }
    poll();

    function reMeasure() {
      const el = document.querySelector(targetSelector);
      if (el) setDiscovered(readRect(el));
    }
    window.addEventListener("scroll", reMeasure, true);
    window.addEventListener("resize", reMeasure);

    return () => {
      cancelled = true;
      window.removeEventListener("scroll", reMeasure, true);
      window.removeEventListener("resize", reMeasure);
    };
  }, [selector, onRoute, reducedMotion]);

  if (!onRoute || !selector) return null;
  return discovered;
}

export function DashboardTourOverlay({
  state,
  onNext,
  onBack,
  onSkip,
}: {
  state: TourState;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const step = DASHBOARD_TOUR_STEPS[state.stepIndex];
  const reducedMotion = usePrefersReducedMotion();
  const isDesktop = useIsDesktop();

  const onRoute = pathname === step?.route;

  useEffect(() => {
    if (step && !onRoute) router.push(step.route);
  }, [step, onRoute, router]);

  const rect = useTourTarget(step?.target ?? null, onRoute, reducedMotion);

  if (!step) return null;

  // Still navigating to this step's page — render a minimal backdrop
  // rather than a mispositioned spotlight against the page we're leaving.
  if (!onRoute) {
    return (
      <div className="fixed inset-0 z-50 bg-ink/20" aria-hidden="true">
        <span className="sr-only">Loading the next part of the tour…</span>
      </div>
    );
  }

  const hasSpotlight = Boolean(step.target) && rect !== null && rect !== "missing";
  const targetRect = hasSpotlight ? (rect as TargetRect) : null;

  const nextLabel = isLastStep(state) ? "Finish" : "Next";
  const card = (
    <TourCard
      title={step.title}
      body={step.body}
      progressLabel={progressLabel(state)}
      onNext={onNext}
      nextLabel={nextLabel}
      onBack={isFirstStep(state) ? undefined : onBack}
      onSkip={onSkip}
      onClose={onSkip}
    />
  );

  // No target at all (the centered "Finish" step), or the target never
  // showed up on the page — both degrade to the same centered treatment.
  if (!targetRect) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
        {card}
      </div>
    );
  }

  const spotlightStyle = {
    position: "fixed" as const,
    top: targetRect.top - 6,
    left: targetRect.left - 6,
    width: targetRect.width + 12,
    height: targetRect.height + 12,
    borderRadius: 12,
    boxShadow: "0 0 0 9999px rgba(27, 24, 21, 0.45)",
    transition: reducedMotion ? "none" : "top 0.2s ease, left 0.2s ease, width 0.2s ease, height 0.2s ease",
  };

  if (!isDesktop) {
    // Mobile: a highlight ring around the target (via the box-shadow
    // trick above, which dims everything OUTSIDE the ring and leaves the
    // target itself uncovered) plus a bottom sheet — never a desktop-sized
    // popover squeezed into a small screen.
    return (
      <>
        <div className="pointer-events-none fixed inset-0 z-50" style={spotlightStyle} aria-hidden="true" />
        <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {card}
        </div>
      </>
    );
  }

  const placement = step.placement === "top" ? "top" : "bottom";
  const popoverWidth = 320;
  const desiredLeft = targetRect.left + targetRect.width / 2 - popoverWidth / 2;
  const left = Math.min(
    Math.max(desiredLeft, VIEWPORT_MARGIN),
    (typeof window !== "undefined" ? window.innerWidth : popoverWidth + VIEWPORT_MARGIN * 2) - popoverWidth - VIEWPORT_MARGIN,
  );
  const top = placement === "bottom" ? targetRect.top + targetRect.height + 16 : undefined;
  const bottom = placement === "top" ? (typeof window !== "undefined" ? window.innerHeight - targetRect.top + 16 : undefined) : undefined;

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-50" style={spotlightStyle} aria-hidden="true" />
      <div className="fixed z-50" style={{ left, top, bottom, width: popoverWidth }}>
        {card}
      </div>
    </>
  );
}
