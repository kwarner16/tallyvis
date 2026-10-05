"use client";

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { cn, buttonVariants } from "@tallyvis/ui";

/**
 * The shared visual content for every tour surface (welcome prompt,
 * desktop popover, mobile bottom sheet, and the centered finish card) —
 * only the outer positioning wrapper differs per caller. Handles the bits
 * every one of those needs identically: focus-on-mount, a lightweight
 * Tab focus trap scoped to its own buttons, and Escape-to-close.
 */
export function TourCard({
  title,
  body,
  progressLabel,
  onNext,
  nextLabel = "Next",
  onBack,
  onSkip,
  skipLabel = "Skip tour",
  onClose,
  className,
}: {
  title: string;
  body: string;
  progressLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  onBack?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  onClose?: () => void;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function trapFocus(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    const container = cardRef.current;
    if (!container) return;
    const focusable = Array.from(
      container.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => !el.hasAttribute("disabled"));
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={trapFocus}
      className={cn(
        "flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-3 rounded-2xl border border-line bg-paper p-5 shadow-xl focus:outline-none sm:w-full",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tour"
            className="-m-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-paper-alt hover:text-ink-soft"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        ) : null}
      </div>

      <p className="text-sm text-ink-soft">{body}</p>

      <div className="mt-1 flex items-center justify-between gap-3">
        {progressLabel ? <span className="text-xs font-medium text-ink-faint">{progressLabel}</span> : <span />}
        <div className="flex items-center gap-2">
          {onSkip ? (
            <button
              type="button"
              onClick={onSkip}
              className="text-xs font-medium text-ink-faint underline-offset-4 hover:text-ink-soft hover:underline"
            >
              {skipLabel}
            </button>
          ) : null}
          {onBack ? (
            <button type="button" onClick={onBack} className={buttonVariants({ variant: "outline", className: "px-3 py-1.5 text-xs" })}>
              Back
            </button>
          ) : null}
          {onNext ? (
            <button type="button" onClick={onNext} className={buttonVariants({ variant: "primary", className: "px-3 py-1.5 text-xs" })}>
              {nextLabel}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
