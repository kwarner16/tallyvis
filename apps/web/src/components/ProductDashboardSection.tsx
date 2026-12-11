import { Container, SectionHeading } from "@tallyvis/ui";
import { LivingDashboard } from "./LivingDashboard";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — "Section 3:
 * Living product dashboard" (approved visualization concept D). Replaces
 * `Hero.tsx` — the headline and `LivingDashboard` visual are UNCHANGED
 * from Phase 2 (reused, not rebuilt), only moved: this is no longer the
 * page's opening section (that's now `IntroducingTallyvis.tsx`, which
 * also now owns the page's single <h1>), so the headline here is an
 * <h2> via `SectionHeading` rather than a second <h1>.
 */
export function ProductDashboardSection() {
  return (
    <section
      id="product-dashboard"
      className="border-y border-dark-line bg-obsidian py-20 sm:py-28"
    >
      <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <Reveal>
          <SectionHeading
            tone="dark"
            heading="Less time quoting. More time earning."
            description="TallyVis embeds on your website and turns the photos your customers upload into a preliminary estimate — analyzed by AI, priced entirely by your own rules."
          />
        </Reveal>

        <Reveal delayMs={120}>
          <LivingDashboard />
        </Reveal>
      </Container>
    </section>
  );
}
