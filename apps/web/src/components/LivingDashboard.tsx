"use client";

import { useEffect, useState } from "react";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — the homepage hero's
 * "living product dashboard" (approved visualization concept D). A
 * faithful, lightweight representation of the REAL dashboard's actual
 * visual language — same quote-status labels/badge color pattern as
 * `apps/app/src/lib/quoteStatusCopy.ts`, same metric-card and quote-row
 * shape as `apps/app/src/components/dashboard/{MetricCard,QuoteList}.tsx`
 * — not a fabricated design. It is NOT a literal import of those
 * components: `apps/web` and `apps/app` stay separate Next.js apps with no
 * cross-app imports (see docs/decisions/0002-app-separation.md), so this
 * is apps/web's own copy of the same visual pattern, built from the same
 * shared `@tallyvis/ui` tokens both apps already use.
 *
 * All data below is hand-authored demo data, explicitly labeled as such in
 * the rendered UI (the "Demo data" pill) — never a real customer, quote,
 * or dollar figure, and no fabricated statistic (conversion rate, revenue
 * claim, customer count) appears anywhere in this component.
 *
 * Motion: ONE entrance (handled by the caller's <Reveal>) plus ONE
 * restrained "incoming estimate" — a 4th row that appears a few seconds
 * after mount, never repeating. Skipped entirely under
 * prefers-reduced-motion, and the dashboard is fully meaningful in its
 * static end state either way (brief: "must remain visually compelling in
 * its static state").
 */

type DemoStatus = "new" | "sent" | "accepted";

const STATUS_LABELS: Record<DemoStatus, string> = {
  new: "New",
  sent: "Sent",
  accepted: "Accepted",
};

/** Mirrors the real app's QUOTE_STATUS_BADGE_CLASSES exactly (same token names, same intent) — see this file's top comment. */
const STATUS_BADGE_CLASSES: Record<DemoStatus, string> = {
  new: "border-accent bg-accent-soft text-accent-strong",
  sent: "border-ink bg-paper text-ink",
  accepted: "border-transparent bg-ink text-paper",
};

interface DemoQuote {
  id: string;
  customer: string;
  property: string;
  status: DemoStatus;
  amount: string;
}

const INITIAL_QUOTES: DemoQuote[] = [
  { id: "q1", customer: "Marcus R.", property: "2-story home", status: "accepted", amount: "$340" },
  { id: "q2", customer: "Priya K.", property: "1-story home", status: "sent", amount: "$215" },
  {
    id: "q3",
    customer: "The Alvarez family",
    property: "3-story home",
    status: "new",
    amount: "$480",
  },
];

const INCOMING_QUOTE: DemoQuote = {
  id: "q4",
  customer: "Dana W.",
  property: "2-story home",
  status: "new",
  amount: "$295",
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function LivingDashboard() {
  const [quotes, setQuotes] = useState(INITIAL_QUOTES);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const timer = setTimeout(() => {
      setQuotes((prev) =>
        prev.some((q) => q.id === INCOMING_QUOTE.id) ? prev : [INCOMING_QUOTE, ...prev],
      );
    }, 2600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-paper shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]">
      <div className="flex items-center justify-between border-b border-line bg-paper-alt px-5 py-3">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
          <span className="text-sm font-semibold text-ink">TallyVis dashboard</span>
        </div>
        <span className="rounded-full border border-line bg-paper px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
          Demo data
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3 p-5 pb-0">
        <div className="rounded-xl border border-line bg-paper-alt p-3">
          <p className="text-xl font-semibold tracking-tight text-ink">12</p>
          <p className="mt-0.5 text-xs text-ink-soft">New quotes</p>
        </div>
        <div className="rounded-xl border border-line bg-paper-alt p-3">
          <p className="text-xl font-semibold tracking-tight text-ink">34</p>
          <p className="mt-0.5 text-xs text-ink-soft">Quotes sent</p>
        </div>
        <div className="rounded-xl border border-line bg-paper-alt p-3">
          <p className="text-xl font-semibold tracking-tight text-ink">$8.6k</p>
          <p className="mt-0.5 text-xs text-ink-soft">Pipeline</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.15em] text-ink-faint">
          Recent estimates
        </p>
        <ul className="flex flex-col gap-2">
          {quotes.map((quote) => (
            <li
              key={quote.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper px-3 py-2.5"
              style={
                quote.id === INCOMING_QUOTE.id ? { animation: "fade-in 0.5s ease-out" } : undefined
              }
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium text-ink">{quote.customer}</span>
                <span className="text-xs text-ink-soft">{quote.property}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASSES[quote.status]}`}
                >
                  {STATUS_LABELS[quote.status]}
                </span>
                <span className="font-mono text-sm text-ink">{quote.amount}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
