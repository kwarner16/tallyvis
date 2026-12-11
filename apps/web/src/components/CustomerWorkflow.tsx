import { Container, SectionHeading } from "@tallyvis/ui";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 5:
 * Autonomous customer workflow" (approved visualization concept C). The
 * brief's one approved deep-forest section — `bg-charcoal-900` is exactly
 * `#172B23` (see @tallyvis/ui/theme.css: "Dark sections... literally
 * painted in the main brand color"), so this reuses the existing shared
 * token rather than adding a new one.
 *
 * Every step below corresponds to a real, verified code path — not an
 * aspirational description: (1)-(2) `/embed/[embedId]` -> `/estimate/*`
 * (apps/app); (3) `analyzePropertyPublic` (services/api); (4)-(5)
 * `calculateWindowCleaningEstimate` against the business's own
 * `PricingConfiguration`; (6) `createQuotePublic` + the dashboard's
 * share-link flow (`generateShareLink`/`sendQuoteEmail`,
 * docs/decisions/0012); (7) `acceptQuoteByToken`. No step here implies
 * TallyVis books an appointment, takes payment, or completes a service —
 * none of those exist in this codebase.
 */
const STEPS = [
  {
    title: "Visit",
    description: "A customer visits the business's own website.",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 21a9 9 0 100-18 9 9 0 000 18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 013 9 14 14 0 01-3 9 14 14 0 01-3-9 14 14 0 013-9z"
      />
    ),
  },
  {
    title: "Submit",
    description: "They upload a few photos and answer guided questions.",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M7 9l5-5 5 5M12 4v12"
      />
    ),
  },
  {
    title: "Analyze",
    description: "TallyVis identifies job characteristics from the photos.",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 3v2m6-2v2M9 19v2m6-2v2M3 9h2m-2 6h2m14-6h2m-2 6h2M7 7h10v10H7V7z"
      />
    ),
  },
  {
    title: "Price",
    description: "The business's own pricing rules are applied.",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 7h18M6 7v12a2 2 0 002 2h8a2 2 0 002-2V7M10 11v6m4-6v6"
      />
    ),
  },
  {
    title: "Estimate",
    description: "A preliminary estimate is generated.",
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 8v8m-4-4h8M12 2a10 10 0 100 20 10 10 0 000-20z"
      />
    ),
  },
  {
    title: "Deliver",
    description: "The business reviews and sends the quote.",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
    ),
  },
  {
    title: "Accept",
    description: "The customer can accept it online.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />,
  },
] as const;

export function CustomerWorkflow() {
  return (
    <section id="customer-workflow" className="bg-charcoal-900 py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Autonomous customer workflow"
          heading="From first visit to accepted quote."
          description="Every step below is real, verified functionality — not a roadmap. TallyVis never books an appointment, takes payment, or completes the job itself; the business stays in control of all of that."
        />

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, i) => (
            <Reveal key={step.title} delayMs={i * 90} className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-accent-on-dark bg-charcoal-800">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    className="h-5 w-5 text-accent-on-dark"
                  >
                    {step.icon}
                  </svg>
                </span>
                <span className="text-xs font-semibold uppercase tracking-[0.15em] text-accent-on-dark">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              <h3 className="text-base font-semibold text-white">{step.title}</h3>
              <p className="text-sm leading-relaxed text-paper/70">{step.description}</p>
            </Reveal>
          ))}
        </div>

        <Reveal
          delayMs={STEPS.length * 90}
          className="mx-auto w-full max-w-xs rounded-2xl border border-line bg-paper p-4"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-ink-faint">
            Quote ready
          </p>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-sm text-ink-soft">2-story home &middot; 14 windows</span>
            <span className="font-mono text-lg font-semibold text-ink">$340</span>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
