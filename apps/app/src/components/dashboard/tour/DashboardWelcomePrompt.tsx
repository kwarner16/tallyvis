"use client";

import { TourCard } from "./TourCard";

/**
 * Shown at most once, ever, per user — see DashboardTourProvider's own
 * comment for why. Purely a choice between starting and declining; it
 * never blocks access to the real dashboard underneath (the backdrop has
 * no click-to-dismiss specifically so a stray click doesn't silently
 * count as either — only the two explicit buttons/Escape do).
 */
export function DashboardWelcomePrompt({ onStart, onDecline }: { onStart: () => void; onDecline: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <TourCard
        title="Welcome to Tallyvis"
        body="Want a quick tour? We'll show you how to test the AI, configure your estimator, and start receiving customer estimates."
        onNext={onStart}
        nextLabel="Start tour"
        onSkip={onDecline}
        skipLabel="Skip for now"
        onClose={onDecline}
      />
    </div>
  );
}
