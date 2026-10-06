import type { Metadata } from "next";
import Link from "next/link";
import { Container, Eyebrow, SectionHeading } from "@tallyvis/ui";
import { JsonLdScript, breadcrumbListJsonLd } from "@/lib/structuredData";
import { WindowCleaningEstimateCalculator } from "@/components/tools/WindowCleaningEstimateCalculator";

const PATH = "/tools/window-cleaning-estimate-calculator";
const TITLE = "Window Cleaning Estimate Calculator";
const DESCRIPTION =
  "A free window cleaning estimate calculator. Enter window count, stories, screens, and your own rates for an instant, itemized pricing calculation — no signup required.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
};

export default function WindowCleaningEstimateCalculatorPage() {
  return (
    <>
      <JsonLdScript
        data={breadcrumbListJsonLd([
          { name: "Tools", path: "/tools" },
          { name: TITLE, path: PATH },
        ])}
      />
      <section className="bg-paper py-16 sm:py-24">
        <Container className="mx-auto flex max-w-3xl flex-col gap-6">
          <Eyebrow>Free tool</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Window cleaning estimate calculator
          </h1>
          <p className="text-lg leading-relaxed text-ink-soft">{DESCRIPTION}</p>
        </Container>
      </section>

      <section className="border-t border-line bg-paper-alt py-16 sm:py-24">
        <Container>
          <WindowCleaningEstimateCalculator />
        </Container>
      </section>

      <section className="border-t border-line bg-paper py-16 sm:py-24">
        <Container className="mx-auto flex max-w-2xl flex-col gap-4">
          <SectionHeading
            eyebrow="How this calculator works"
            heading="The same pricing math, not a different guess"
            description="This tool runs the exact calculation logic Tallyvis's own pricing engine uses — base price, per-window rate, story surcharges, screens, tracks, hard-water treatment, difficulty multipliers, and a minimum job price. The rate card starts from Tallyvis's own default starting rates and is fully editable, since only you know your actual pricing."
          />
          <p className="text-base leading-relaxed text-ink-soft">
            This calculator only does the arithmetic — it doesn&rsquo;t count windows for you. For that,
            see{" "}
            <Link href="/ai-window-cleaning-estimator" className="font-medium text-accent-strong hover:text-accent">
              how Tallyvis&rsquo;s AI estimator
            </Link>{" "}
            turns customer-submitted photos into the window count and job details this calculator
            takes as input, or read{" "}
            <Link href="/guides/how-to-quote-window-cleaning-jobs-from-photos" className="font-medium text-accent-strong hover:text-accent">
              how to quote window cleaning jobs from photos
            </Link>{" "}
            for the manual method.
          </p>
        </Container>
      </section>
    </>
  );
}
