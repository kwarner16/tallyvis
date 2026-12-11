import { Container, SectionHeading } from "@tallyvis/ui";
import { LiveEstimatingDemo } from "./LiveEstimatingDemo";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 — "Section 5: Live estimating engine" (Phase 2.1
 * renumbering; background and content unchanged — the brief explicitly
 * keeps this section dark: "graphite or obsidian"). Originally absorbed
 * the old `BusinessControl.tsx`/`TechPipeline.tsx` core message (business
 * controls pricing, AI only assists) into this section's supporting copy.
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
