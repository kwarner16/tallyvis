"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { DashboardTourStatus } from "@tallyvis/api";
import { completeDashboardTourAction, skipDashboardTourAction } from "@/lib/dashboardTourActions";
import {
  CLOSED_TOUR_STATE,
  closeTour,
  goBack,
  goNext,
  handleRouteChange,
  shouldOfferWelcomePrompt,
  startTour,
  type TourState,
} from "@/lib/dashboardTour/tourState";
import { DashboardWelcomePrompt } from "./DashboardWelcomePrompt";
import { DashboardTourOverlay } from "./DashboardTourOverlay";

interface DashboardTourContextValue {
  /** Opens the tour directly at step 1 — used by Settings' "Take dashboard tour," which never re-shows the welcome prompt and never touches persisted status (see migration 0019's comment). */
  restartTour: () => void;
}

const DashboardTourContext = createContext<DashboardTourContextValue | null>(null);

/** Settings' "Take dashboard tour" action — throws outside the provider so a missing mount is a loud bug, not a silent no-op. */
export function useDashboardTour(): DashboardTourContextValue {
  const ctx = useContext(DashboardTourContext);
  if (!ctx) throw new Error("useDashboardTour() must be used inside DashboardTourProvider.");
  return ctx;
}

/**
 * First-time dashboard tour (pre-launch UX pass). Mounted once in
 * DashboardShell, which stays mounted across every /dashboard/* route
 * change (Next.js layouts persist across navigation within the same
 * segment) — so the tour's own state survives the route changes it
 * drives between steps, without needing to round-trip through the URL or
 * sessionStorage.
 *
 * `initialStatus` comes from the server (dashboard/layout.tsx, via
 * `getDashboardTourStatus`) so the welcome prompt's one-time-ever
 * behavior is correct from first paint, instead of flashing before a
 * client fetch resolves.
 */
export function DashboardTourProvider({
  initialStatus,
  mobileNavOpen,
  onOpenMobileNav,
  children,
}: {
  initialStatus: DashboardTourStatus;
  /** DashboardShell's own mobile nav drawer state — the tour never keeps a duplicate copy of this. */
  mobileNavOpen: boolean;
  /** Reveals the real mobile nav drawer (DashboardShell's hamburger menu) so a "navigate" step's highlighted link is actually visible/clickable — never a tour-only fake button. */
  onOpenMobileNav: () => void;
  children: ReactNode;
}) {
  const [tourState, setTourState] = useState<TourState>(CLOSED_TOUR_STATE);
  // Shown only once, ever, per user — never re-derived from `initialStatus`
  // after mount, so declining/completing the tour in THIS session (which
  // doesn't change `initialStatus`, a server-rendered prop) can't make the
  // prompt reappear on a later render within the same session.
  const [showWelcome, setShowWelcome] = useState(() => shouldOfferWelcomePrompt(initialStatus));

  const persistSkip = useCallback(() => {
    void skipDashboardTourAction();
  }, []);

  const persistComplete = useCallback(() => {
    void completeDashboardTourAction();
  }, []);

  const startFromWelcome = useCallback(() => {
    setShowWelcome(false);
    setTourState(startTour());
  }, []);

  const declineWelcome = useCallback(() => {
    setShowWelcome(false);
    persistSkip();
  }, [persistSkip]);

  const restartTour = useCallback(() => {
    setShowWelcome(false);
    setTourState(startTour());
  }, []);

  const handleNext = useCallback(() => {
    setTourState((prev) => {
      const next = goNext(prev);
      if (!next.active) persistComplete();
      return next;
    });
  }, [persistComplete]);

  const handleBack = useCallback(() => {
    setTourState((prev) => goBack(prev));
  }, []);

  const handleSkip = useCallback(() => {
    setTourState(closeTour());
    persistSkip();
  }, [persistSkip]);

  /** The only place a "navigate" step ever advances — see handleRouteChange's own comment. Called from DashboardTourOverlay whenever the real pathname changes, for any reason. */
  const handlePathnameChange = useCallback(
    (pathname: string) => {
      setTourState((prev) => {
        const next = handleRouteChange(prev, pathname);
        if (prev.active && !next.active) persistComplete();
        return next;
      });
    },
    [persistComplete],
  );

  const contextValue = useMemo<DashboardTourContextValue>(() => ({ restartTour }), [restartTour]);

  return (
    <DashboardTourContext.Provider value={contextValue}>
      {children}
      {showWelcome ? (
        <DashboardWelcomePrompt onStart={startFromWelcome} onDecline={declineWelcome} />
      ) : null}
      {tourState.active ? (
        <DashboardTourOverlay
          state={tourState}
          onNext={handleNext}
          onBack={handleBack}
          onSkip={handleSkip}
          onPathnameChange={handlePathnameChange}
          mobileNavOpen={mobileNavOpen}
          onOpenMobileNav={onOpenMobileNav}
        />
      ) : null}
    </DashboardTourContext.Provider>
  );
}
