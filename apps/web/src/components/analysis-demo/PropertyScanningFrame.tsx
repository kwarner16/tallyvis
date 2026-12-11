import { PropertyPlaceholder } from "./PropertyPlaceholder";
import { PropertyScanningOverlay } from "./PropertyScanningOverlay";

/**
 * TallyVis V2 Phase 2 (marketing redesign) — replaces `PropertyComparison`
 * (the draggable before/after slider) for the redesigned section 3. The
 * brief's new interaction model is "runs once on viewport entry, optional
 * replay" rather than a manually-dragged reveal, so the drag interaction
 * itself is retired along with the cartoon house it revealed — a single
 * frame with the detection overlay appearing progressively communicates
 * the same "analysis in progress -> complete" idea more directly. See
 * `PropertyScanning.tsx` for the viewport-trigger logic this wraps.
 */
export interface PropertyScanningFrameProps {
  revealedIds: Set<string>;
  revealStoryMarker: boolean;
  running: boolean;
}

export function PropertyScanningFrame({
  revealedIds,
  revealStoryMarker,
  running,
}: PropertyScanningFrameProps) {
  return (
    <div className="relative aspect-[640/440] w-full overflow-hidden rounded-2xl border border-dark-line">
      <PropertyPlaceholder className="absolute inset-0 h-full w-full" />
      <PropertyScanningOverlay revealedIds={revealedIds} revealStoryMarker={revealStoryMarker} />

      {running ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-0.5 bg-accent-on-dark [animation:scan-sweep-top_2.6s_ease-in-out_1_forwards]"
        />
      ) : null}

      <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-accent-on-dark px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-obsidian">
        TallyVis analysis
      </span>
    </div>
  );
}
