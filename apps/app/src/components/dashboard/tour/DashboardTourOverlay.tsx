"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DASHBOARD_TOUR_STEPS, isNavigateStep, type TourPlacement } from "@/lib/dashboardTour/steps";
import { isFirstStep, isLastStep, progressLabel, type TourState } from "@/lib/dashboardTour/tourState";
import { TourCard } from "./TourCard";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** How long to keep polling for a step's target element before giving up and falling back to a centered card — generous enough for a slow data fetch on the destination page (or, for a "navigate" step, for the mobile nav drawer to actually open), short enough that a genuinely missing target (a renamed selector) fails visibly during development rather than hanging silently. */
const TARGET_WAIT_TIMEOUT_MS = 4000;
const POLL_INTERVAL_MS = 150;
/** Mirrors DashboardShell's own desktop-sidebar breakpoint (see that component's `lg:` classes) so the tour's "desktop popover vs. mobile sheet" split matches the layout the user is actually looking at. */
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";
const VIEWPORT_MARGIN = 16;
const POPOVER_WIDTH = 320;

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
 * `document.querySelector` alone isn't enough for a nav link: the exact
 * same `data-tour-nav="..."` attribute exists on BOTH the desktop
 * sidebar's copy and the mobile drawer's copy of `NavLinks` (see
 * DashboardShell.tsx) — only one is ever actually on screen. This picks
 * whichever matching element currently has real layout size, so the
 * spotlight always lands on the one the user can actually see, on either
 * breakpoint, without the caller needing to know which DOM copy is which.
 */
function queryVisibleElement(selector: string): Element | null {
  const candidates = document.querySelectorAll(selector);
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}

/**
 * Finds and tracks an "info" step's target element once the tour has
 * navigated to its route. Returns `null` while still on the wrong route
 * or still waiting, and `"missing"` if the selector never resolves
 * within the timeout (a renamed/removed `data-tour` attribute, or a page
 * that failed to load) — the caller falls back to a plain centered card
 * rather than ever getting stuck.
 */
function useInfoTarget(selector: string | null, onRoute: boolean, reducedMotion: boolean): TargetRect | "missing" | null {
  const [discovered, setDiscovered] = useState<TargetRect | "missing" | null>(null);

  useEffect(() => {
    if (!onRoute || !selector) return;

    const targetSelector = selector;
    let cancelled = false;
    let elapsed = 0;

    function poll() {
      if (cancelled) return;
      const el = queryVisibleElement(targetSelector);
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
      const el = queryVisibleElement(targetSelector);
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

/**
 * Finds and tracks a "navigate" step's real nav link — unlike
 * `useInfoTarget`, this never gates on being on a particular route (nav
 * links exist on every dashboard page) and, on mobile, asks DashboardShell
 * to open its real nav drawer (`onOpenMobileNav`) if the link isn't
 * visible yet rather than ever faking one.
 */
function useNavTarget(
  selector: string,
  active: boolean,
  isDesktop: boolean,
  mobileNavOpen: boolean,
  onOpenMobileNav: () => void,
  reducedMotion: boolean,
): TargetRect | "missing" | null {
  const [discovered, setDiscovered] = useState<TargetRect | "missing" | null>(null);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let elapsed = 0;
    let askedToOpenMobileNav = false;

    function poll() {
      if (cancelled) return;
      const el = queryVisibleElement(selector);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
        window.setTimeout(() => {
          if (cancelled) return;
          setDiscovered(readRect(el));
        }, reducedMotion ? 0 : 300);
        return;
      }
      if (!isDesktop && !mobileNavOpen && !askedToOpenMobileNav) {
        askedToOpenMobileNav = true;
        onOpenMobileNav();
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
      const el = queryVisibleElement(selector);
      if (el) setDiscovered(readRect(el));
    }
    window.addEventListener("scroll", reMeasure, true);
    window.addEventListener("resize", reMeasure);

    return () => {
      cancelled = true;
      window.removeEventListener("scroll", reMeasure, true);
      window.removeEventListener("resize", reMeasure);
    };
  }, [selector, active, isDesktop, mobileNavOpen, onOpenMobileNav, reducedMotion]);

  if (!active) return null;
  return discovered;
}

/**
 * Shared spotlight + positioned-card layout for every step, info or
 * navigate alike — only `placement` and whether a target was ever found
 * differ. `placement: "right"` is navigate-step-only (a sidebar link's
 * natural tooltip direction); info steps only ever use "top"/"bottom"/
 * "center".
 */
function TourSpotlight({
  targetRect,
  placement,
  isDesktop,
  reducedMotion,
  card,
}: {
  targetRect: TargetRect | null;
  placement: TourPlacement | "right";
  isDesktop: boolean;
  reducedMotion: boolean;
  card: ReactNode;
}) {
  if (!targetRect || placement === "center") {
    return <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">{card}</div>;
  }

  const spotlightStyle = {
    position: "fixed" as const,
    top: targetRect.top - 6,
    left: targetRect.left - 6,
    width: targetRect.width + 12,
    height: targetRect.height + 12,
    borderRadius: 12,
    // rgb(23, 43, 35) is --color-ink (#172B23, V2 brand palette) — kept as a
    // literal rgba() rather than the CSS var because `boxShadow` needs an
    // alpha channel baked in; must stay in sync with the `bg-ink/40` dimming
    // used by the "center" placement case just above for the same purpose.
    boxShadow: "0 0 0 9999px rgba(23, 43, 35, 0.45)",
    transition: reducedMotion ? "none" : "top 0.2s ease, left 0.2s ease, width 0.2s ease, height 0.2s ease",
  };

  if (!isDesktop) {
    // Mobile: the spotlight ring (via the box-shadow trick above, which
    // dims everything OUTSIDE the ring and leaves the target itself
    // uncovered) plus the existing bottom-sheet pattern — never a
    // desktop-sized popover squeezed into a small screen.
    return (
      <>
        <div className="pointer-events-none fixed inset-0 z-50" style={spotlightStyle} aria-hidden="true" />
        <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {card}
        </div>
      </>
    );
  }

  let left: number;
  let top: number | undefined;
  let bottom: number | undefined;

  if (placement === "right") {
    left = Math.min(
      targetRect.left + targetRect.width + 16,
      (typeof window !== "undefined" ? window.innerWidth : POPOVER_WIDTH + VIEWPORT_MARGIN * 2) - POPOVER_WIDTH - VIEWPORT_MARGIN,
    );
    top = Math.max(targetRect.top, VIEWPORT_MARGIN);
  } else {
    const desiredLeft = targetRect.left + targetRect.width / 2 - POPOVER_WIDTH / 2;
    left = Math.min(
      Math.max(desiredLeft, VIEWPORT_MARGIN),
      (typeof window !== "undefined" ? window.innerWidth : POPOVER_WIDTH + VIEWPORT_MARGIN * 2) - POPOVER_WIDTH - VIEWPORT_MARGIN,
    );
    top = placement === "bottom" ? targetRect.top + targetRect.height + 16 : undefined;
    bottom = placement === "top" ? (typeof window !== "undefined" ? window.innerHeight - targetRect.top + 16 : undefined) : undefined;
  }

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-50" style={spotlightStyle} aria-hidden="true" />
      <div className="fixed z-50" style={{ left, top, bottom, width: POPOVER_WIDTH }}>
        {card}
      </div>
    </>
  );
}

export function DashboardTourOverlay({
  state,
  onNext,
  onBack,
  onSkip,
  onPathnameChange,
  mobileNavOpen,
  onOpenMobileNav,
}: {
  state: TourState;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  onPathnameChange: (pathname: string) => void;
  mobileNavOpen: boolean;
  onOpenMobileNav: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const step = DASHBOARD_TOUR_STEPS[state.stepIndex];
  const reducedMotion = usePrefersReducedMotion();
  const isDesktop = useIsDesktop();
  const navigateStep = step && isNavigateStep(step) ? step : undefined;
  const infoStep = step && !isNavigateStep(step) ? step : undefined;

  // The ONLY place a real route change is observed — never acted on by
  // auto-navigating anything; see handleRouteChange's own comment for why
  // this covers a real nav-item click, browser back/forward, or a typed
  // URL identically.
  useEffect(() => {
    if (pathname) onPathnameChange(pathname);
  }, [pathname, onPathnameChange]);

  const onRoute = pathname === infoStep?.route;

  // "info" steps alone auto-navigate — a "navigate" step's entire point
  // is that the user clicks the real nav item themselves (see
  // lib/dashboardTour/steps.ts's own comment); this must never
  // router.push for one.
  useEffect(() => {
    if (infoStep && !onRoute) router.push(infoStep.route);
  }, [infoStep, onRoute, router]);

  const infoRect = useInfoTarget(infoStep?.target ?? null, onRoute, reducedMotion);
  const navRect = useNavTarget(
    navigateStep?.navTarget ?? "",
    Boolean(navigateStep),
    isDesktop,
    mobileNavOpen,
    onOpenMobileNav,
    reducedMotion,
  );

  if (!step) return null;

  if (navigateStep) {
    const hasSpotlight = navRect !== null && navRect !== "missing";
    const card = (
      <TourCard
        title={navigateStep.title}
        body={navigateStep.body}
        progressLabel={progressLabel(state)}
        onBack={isFirstStep(state) ? undefined : onBack}
        onSkip={onSkip}
        onClose={onSkip}
      />
    );
    return (
      <TourSpotlight
        targetRect={hasSpotlight ? (navRect as TargetRect) : null}
        placement={isDesktop ? "right" : "bottom"}
        isDesktop={isDesktop}
        reducedMotion={reducedMotion}
        card={card}
      />
    );
  }

  // Unreachable in practice (every step is either a navigateStep, handled
  // above, or an infoStep) — satisfies TypeScript's narrowing without a
  // non-null assertion.
  if (!infoStep) return null;

  // Still navigating to this "info" step's page — render a minimal
  // backdrop rather than a mispositioned spotlight against the page
  // we're leaving.
  if (!onRoute) {
    return (
      <div className="fixed inset-0 z-50 bg-ink/20" aria-hidden="true">
        <span className="sr-only">Loading the next part of the tour…</span>
      </div>
    );
  }

  const hasSpotlight = Boolean(infoStep.target) && infoRect !== null && infoRect !== "missing";
  const nextLabel = isLastStep(state) ? "Finish" : "Next";
  const card = (
    <TourCard
      title={infoStep.title}
      body={infoStep.body}
      progressLabel={progressLabel(state)}
      onNext={onNext}
      nextLabel={nextLabel}
      onBack={isFirstStep(state) ? undefined : onBack}
      onSkip={onSkip}
      onClose={onSkip}
    />
  );

  return (
    <TourSpotlight
      targetRect={hasSpotlight ? (infoRect as TargetRect) : null}
      placement={infoStep.placement}
      isDesktop={isDesktop}
      reducedMotion={reducedMotion}
      card={card}
    />
  );
}
