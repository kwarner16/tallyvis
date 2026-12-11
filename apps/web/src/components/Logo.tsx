import Image from "next/image";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — the official
 * TallyVis wordmark, replacing the previous text-based "Tallyvis" + dot
 * treatment across apps/web ONLY (see this phase's implementation report,
 * section covering the audit of remaining apps/app text wordmarks — those
 * are deliberately NOT touched in this marketing-only phase).
 *
 * Source asset: `public/brand/tallyvis-logo-transparent.png` — a tightly
 * cropped, alpha-matted crop of the owner-supplied
 * "Lime-Green Tallyvis Logo.png" (1254x1254, substantial white padding).
 * The untouched original is preserved separately at
 * `public/brand/tallyvis-logo-original.png`; a white-background (non-
 * transparent) crop also exists at `public/brand/tallyvis-logo.png` for
 * any future context that specifically needs one. See the report for
 * exactly how the crop/alpha-matte was produced (no vector/SVG tool was
 * available in this environment — this is an optimized raster asset, not
 * a renamed PNG pretending to be a vector one; stated honestly rather
 * than faked).
 *
 * Intrinsic dimensions (872x314, the source crop's real pixel size) are
 * passed to `next/image` so it can reserve layout space and avoid shift;
 * `className`/`style` control the RENDERED size — pass something like
 * `h-7 w-auto` so the aspect ratio is preserved automatically at every
 * size, rather than a fixed width/height per call site.
 */
export interface LogoProps {
  className?: string;
  priority?: boolean;
}

export function Logo({ className = "h-7 w-auto", priority = false }: LogoProps) {
  return (
    <Image
      src="/brand/tallyvis-logo-transparent.png"
      alt="Tallyvis"
      width={872}
      height={314}
      className={className}
      priority={priority}
    />
  );
}
