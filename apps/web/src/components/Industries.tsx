import { Container, SectionHeading } from "@tallyvis/ui";
import { verticals } from "@tallyvis/config";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 — "Section 7: Supported industries." Phase 2.1 (2026-12
 * final visual refinement) moves this from obsidian to soft white, per
 * the owner's "too dark" feedback — underlying data/logic unchanged,
 * still driven entirely by `@tallyvis/config`'s `verticals` registry.
 *
 * No photography here — same blocker as everywhere else in this
 * codebase: no licensed/owned imagery available in this environment.
 * Kept as the existing clean typographic treatment rather than inventing
 * placeholder photos for 8 unlaunched industries (brief: "Do not block
 * this refinement on sourcing photography").
 */
const activeVertical = Object.values(verticals).find((v) => v.status === "active");
const plannedVerticals = Object.values(verticals).filter((v) => v.status === "planned");

export function Industries() {
  return (
    <section id="industries" className="border-t border-line bg-paper py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          eyebrow="Industries"
          heading="Built for the work you do."
          description="TallyVis's architecture separates computer vision from vertical-specific job characteristics and pricing rules — which is what makes a new industry additive, not a rewrite."
        />

        <Reveal className="flex flex-col gap-6">
          {activeVertical ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent bg-accent-soft px-6 py-5">
              <div>
                <p className="text-lg font-semibold text-ink">{activeVertical.label}</p>
                <p className="text-sm text-ink-soft">Available now</p>
              </div>
              <span className="rounded-full bg-highlight px-3 py-1 text-xs font-semibold text-highlight-foreground">
                Live
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {plannedVerticals.map((vertical) => (
              <div
                key={vertical.key}
                className="flex flex-col gap-1 rounded-xl border border-line bg-white px-4 py-4"
              >
                <p className="text-sm font-medium text-ink">{vertical.label}</p>
                <p className="text-xs text-ink-faint">Planned</p>
              </div>
            ))}
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
