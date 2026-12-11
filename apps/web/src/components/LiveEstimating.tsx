import { Container, SectionHeading } from "@tallyvis/ui";
import { LiveEstimatingDemo } from "./LiveEstimatingDemo";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 4: Live
 * estimating engine." Absorbs the old `BusinessControl.tsx`/
 * `TechPipeline.tsx` core message (business controls pricing, AI only
 * assists) into this section's supporting copy rather than keeping them
 * as separate sections — the brief's 9-section structure is deliberately
 * leaner than the previous 13-section homepage.
 */
export function LiveEstimating() {
  return (
    <section id="live-estimating" className="border-t border-dark-line bg-obsidian py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Live estimating engine"
          heading="Your rates. Your rules. Instantly calculated."
          description="AI identifies what a job involves. It never decides what it's worth — your own pricing rules do, applied the same way to every estimate, every time. Try it below."
        />
        <Reveal>
          <LiveEstimatingDemo />
        </Reveal>
      </Container>
    </section>
  );
}
