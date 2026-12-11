/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — replaces the cartoon
 * illustrated house (`@tallyvis/ui`'s `PropertyPhoto`) on the marketing
 * site only. `PropertyPhoto`/`AnalysisOverlay` themselves are UNTOUCHED —
 * `apps/app/src/components/dashboard/QuoteVisual.tsx` still uses them for
 * real, deployed dashboard functionality (every quote detail page), and
 * the brief explicitly says to isolate a marketing replacement rather
 * than touch something the application still depends on. This file is
 * apps/web-only, never imported by apps/app.
 *
 * KNOWN LIMITATION, STATED HONESTLY: the brief's actual creative
 * direction asks for "realistic architectural photography" here. No
 * licensed, owned, or provenance-documented photograph was available to
 * this implementation (no image-generation tool, no ability to verify
 * usage rights on a hotlinked third-party image — both explicitly
 * required and explicitly prohibited, respectively, by the brief itself).
 * Rather than hotlink an unlicensed image or fabricate a "real photo"
 * claim, this renders a deliberately abstract, schematic line-art
 * placeholder — NOT a cartoon (no color fills, no sky/bushes/shading,
 * none of the illustration style being removed) — with an explicit label
 * identifying it as a placeholder. Swapping in a real photo later means
 * replacing this one component with a <PropertyPhotoReal src=... /> that
 * renders an <Image>; `PropertyScanningOverlay`'s percentage-based
 * detection regions were deliberately chosen to still make sense against
 * most front-facing property photos without redesigning the overlay.
 */

export interface DetectionRegion {
  id: string;
  /** All percent (0-100) of the frame — deliberately NOT pixel/viewBox
   *  coordinates. A percentage-based box stays correctly aligned with its
   *  underlying image at any responsive size with zero extra logic — the
   *  SVG transform-box cross-browser bug `@tallyvis/ui/theme.css` already
   *  documents (WebKit resolves a percentage `transform` against a
   *  shape's own tiny bounding box, not the SVG viewport) simply cannot
   *  occur here, since nothing here is an SVG transform. */
  left: number;
  top: number;
  width: number;
  height: number;
  label: string;
}

/** Two stories' worth of window regions on the placeholder facade below — matches DEMO_CHARACTERISTICS' 1-story/8-window shape loosely; only 4 are needed for the demo's own reveal sequence. */
export const DETECTION_REGIONS: Record<string, DetectionRegion> = {
  "window-upper-left": {
    id: "window-upper-left",
    left: 21,
    top: 29,
    width: 15,
    height: 16,
    label: "Double-hung",
  },
  "window-upper-right": {
    id: "window-upper-right",
    left: 64,
    top: 29,
    width: 15,
    height: 16,
    label: "Double-hung",
  },
  "window-lower-left": {
    id: "window-lower-left",
    left: 21,
    top: 55,
    width: 15,
    height: 15,
    label: "Double-hung",
  },
  "window-lower-right": {
    id: "window-lower-right",
    left: 64,
    top: 55,
    width: 15,
    height: 15,
    label: "Double-hung",
  },
};

/** Where the "story" divider line sits — matches the roofline-to-ground split a real 1-story facade would show. */
export const STORY_LINE_TOP = 52;

/**
 * The placeholder itself — a neutral, schematic facade outline. Pure
 * stroke (no fill beyond the flat background), deliberately avoiding
 * every cartoon-illustration trait (sky, bushes, color gradients, shading)
 * the brief asks to remove, while clearly not attempting to pass as a
 * real photograph either — see this file's top comment.
 */
export function PropertyPlaceholder({ className }: { className?: string }) {
  return (
    <div className={`relative overflow-hidden bg-surface-elevated ${className ?? ""}`}>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        {/* Subtle blueprint grid */}
        {Array.from({ length: 9 }, (_, i) => (i + 1) * 10).map((x) => (
          <line
            key={`v${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={100}
            stroke="currentColor"
            strokeWidth={0.15}
            className="text-dark-line"
          />
        ))}
        {Array.from({ length: 9 }, (_, i) => (i + 1) * 10).map((y) => (
          <line
            key={`h${y}`}
            x1={0}
            y1={y}
            x2={100}
            y2={y}
            stroke="currentColor"
            strokeWidth={0.15}
            className="text-dark-line"
          />
        ))}

        {/* Roofline */}
        <path
          d="M 12 20 L 50 4 L 88 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={0.8}
          className="text-silver"
          strokeLinejoin="round"
        />
        {/* Facade */}
        <rect
          x={15}
          y={20}
          width={70}
          height={65}
          fill="none"
          stroke="currentColor"
          strokeWidth={0.8}
          className="text-silver"
        />
        {/* Door */}
        <rect
          x={44}
          y={68}
          width={12}
          height={17}
          fill="none"
          stroke="currentColor"
          strokeWidth={0.6}
          className="text-dark-line-strong"
        />
        {/* Windows (outline only — the real detection boxes draw on top of these via PropertyScanningOverlay) */}
        {Object.values(DETECTION_REGIONS).map((region) => (
          <rect
            key={region.id}
            x={region.left}
            y={region.top}
            width={region.width}
            height={region.height}
            fill="none"
            stroke="currentColor"
            strokeWidth={0.6}
            className="text-dark-line-strong"
          />
        ))}
      </svg>

      <span className="absolute bottom-3 left-3 rounded-full bg-obsidian/80 px-2.5 py-1 text-[10px] font-medium text-silver backdrop-blur">
        Sample property &mdash; licensed photography pending
      </span>
    </div>
  );
}
