import { Container, SectionHeading } from "@tallyvis/ui";
import { verticals } from "@tallyvis/config";
import { Reveal } from "./Reveal";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 6:
 * Supported industries." Restyled for the dark marketing theme; the
 * underlying data/logic is unchanged from before this redesign — driven
 * entirely by `@tallyvis/config`'s `verticals` registry, so enabling a
 * real new industry later needs no homepage redesign, exactly as the
 * brief asks ("reusable industry presentation components").
 *
 * No photography here either — same blocker as PropertyPlaceholder.tsx
 * (no licensed/owned imagery available in this environment); kept as the
 * existing clean typographic treatment rather than inventing placeholder
 * photos for 8 unlaunched industries.
 */
const activeVertical = Object.values(verticals).find((v) => v.status === "active");
const plannedVerticals = Object.values(verticals).filter((v) => v.status === "planned");

export function Industries() {
  return (
    <section id="industries" className="border-t border-dark-line bg-obsidian py-24">
      <Container className="flex flex-col gap-12">
        <SectionHeading
          tone="dark"
          eyebrow="Industries"
          heading="Built for the work you do."
          description="TallyVis's architecture separates computer vision from vertical-specific job characteristics and pricing rules — which is what makes a new industry additive, not a rewrite."
        />

        <Reveal className="flex flex-col gap-6">
          {activeVertical ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent-on-dark bg-charcoal-900 px-6 py-5">
              <div>
                <p className="text-lg font-semibold text-white">{activeVertical.label}</p>
                <p className="text-sm text-silver">Available now</p>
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
                className="flex flex-col gap-1 rounded-xl border border-dark-line bg-graphite px-4 py-4"
              >
                <p className="text-sm font-medium text-white">{vertical.label}</p>
                <p className="text-xs text-silver">Planned</p>
              </div>
            ))}
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
