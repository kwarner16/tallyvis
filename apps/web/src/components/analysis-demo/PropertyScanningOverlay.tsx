import { DETECTION_REGIONS, STORY_LINE_TOP, type DetectionRegion } from "./PropertyPlaceholder";

/**
 * TallyVis V2 Phase 2 (marketing redesign) — percentage-positioned
 * detection boxes drawn over `PropertyPlaceholder`. Visual language
 * (thin border + corner brackets) matches `@tallyvis/ui`'s
 * `AnalysisOverlay` intentionally, but this is a separate, apps/web-only
 * component (plain CSS absolute positioning, not SVG) — see
 * PropertyPlaceholder.tsx's top comment for why.
 *
 * HONESTY NOTE (brief requirement, not optional): the real AI pipeline
 * (`services/ai/src/types.ts`'s `RawPropertyObservation`) returns only
 * scalar fields — window count, stories, type, screens, tracks,
 * accessibility, condition, per-field confidence — NEVER a bounding box
 * or pixel coordinate for an individual window. These boxes are
 * illustrative UI, not real model output, and the caller is required to
 * say so visibly (see PropertyScanning.tsx's on-screen label) — not just
 * in a footnote, per the brief's explicit instruction not to misrepresent
 * decorative overlays as real model output.
 */
function DetectionBox({ region }: { region: DetectionRegion }) {
  return (
    <div
      className="absolute border border-accent-on-dark"
      style={{
        left: `${region.left}%`,
        top: `${region.top}%`,
        width: `${region.width}%`,
        height: `${region.height}%`,
        animation: "fade-in 0.35s ease-out",
      }}
    >
      {[
        "-top-1 -left-1 border-t border-l",
        "-top-1 -right-1 border-t border-r",
        "-bottom-1 -left-1 border-b border-l",
        "-bottom-1 -right-1 border-b border-r",
      ].map((pos) => (
        <span key={pos} className={`absolute h-2.5 w-2.5 border-accent-on-dark ${pos}`} />
      ))}
    </div>
  );
}

export interface PropertyScanningOverlayProps {
  revealedIds: Set<string>;
  revealStoryMarker: boolean;
}

export function PropertyScanningOverlay({
  revealedIds,
  revealStoryMarker,
}: PropertyScanningOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 h-full w-full">
      {revealStoryMarker ? (
        <div
          className="absolute left-0 right-0 border-t border-dashed border-accent-on-dark/70"
          style={{ top: `${STORY_LINE_TOP}%`, animation: "fade-in 0.35s ease-out" }}
        >
          <span className="absolute -top-6 left-3 rounded bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-white">
            Level 01
          </span>
        </div>
      ) : null}

      {Object.values(DETECTION_REGIONS)
        .filter((region) => revealedIds.has(region.id))
        .map((region) => (
          <DetectionBox key={region.id} region={region} />
        ))}
    </div>
  );
}
