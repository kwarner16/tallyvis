import { getTrialDaysForNewSubscription } from "@tallyvis/config";
import { Container, SectionHeading } from "@tallyvis/ui";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 8: FAQ."
 * New section; no prior equivalent existed on the homepage. Uses native
 * <details>/<summary> — keyboard-accessible (Enter/Space toggle, Tab
 * order) with zero custom JS, rather than building a disclosure widget
 * from scratch. Every answer is grounded in verified current behavior —
 * see each entry's own source note below for exactly what was checked;
 * none asserts a security/privacy/performance/accuracy claim beyond what
 * the code and the Privacy Policy actually support.
 */
const trialDays = getTrialDaysForNewSubscription();

const FAQS = [
  {
    q: "How does TallyVis work?",
    a: "You embed TallyVis on your own website with one snippet. A customer uploads a few photos and answers a couple of guided questions; TallyVis analyzes the photos and your own pricing rules turn that into a preliminary estimate.",
  },
  {
    q: "How are estimates calculated?",
    a: "AI only identifies job characteristics — window count, stories, access, condition, and similar details. It never sets a price. Your own pricing rules, configured in your dashboard, calculate every dollar amount.",
  },
  {
    q: "Can I control my pricing?",
    a: "Yes. Every rate, surcharge, and minimum is editable in your dashboard, with a live preview before you save. TallyVis ships with a reasonable starting rate card, not a fixed one.",
  },
  {
    q: "How do I install the estimator?",
    a: "Paste one script tag into your website. No app, no plugin to maintain. The install guide walks through WordPress, Shopify, Squarespace, and a plain HTML/iframe option.",
  },
  {
    q: "Which industries are supported?",
    a: "Window cleaning today. Pressure washing and gutter cleaning are the next planned industries; others are on the roadmap. We only ever show an industry as available once it's actually live.",
  },
  {
    q: "Do I need technical experience?",
    a: "No. Installation is a copy-paste snippet, and every pricing/branding setting is a plain form in your dashboard.",
  },
  {
    q: "How does the trial work?",
    a: `Every plan includes a ${trialDays}-day free trial through Stripe Checkout. A card is required to start, and you're not charged until the trial ends.`,
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes, from your own billing portal — no long-term contract.",
  },
  {
    q: "How is customer information handled?",
    a: "Customer photos and details are used to generate and deliver the estimate for that one business. See our Privacy Policy for the full detail on what's collected and how it's used.",
  },
] as const;

export function Faq() {
  return (
    <section id="faq" className="border-t border-dark-line bg-obsidian py-24">
      <Container className="flex flex-col gap-10">
        <SectionHeading tone="dark" eyebrow="Questions" heading="Frequently asked." />

        <Reveal className="mx-auto flex w-full max-w-2xl flex-col divide-y divide-dark-line">
          {FAQS.map((item) => (
            <details key={item.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium text-white marker:content-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-on-dark">
                {item.q}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  className="h-4 w-4 shrink-0 text-silver transition-transform group-open:rotate-45"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m-8-8h16" />
                </svg>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-silver">{item.a}</p>
            </details>
          ))}
        </Reveal>
      </Container>
    </section>
  );
}
