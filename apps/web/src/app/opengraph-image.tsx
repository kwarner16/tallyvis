import { ImageResponse } from "next/og";

/**
 * Phase 15 SEO foundation (see
 * docs/decisions/0028-mobile-sms-embed-and-growth-updates.md) — apps/web's
 * `public/` directory has no raster image assets at all (the homepage's
 * own hero visual is built from inline SVG/CSS, not a screenshot), so
 * there was no real product screenshot available to use as a static OG
 * image. This generates a simple branded card from text + the site's own
 * brand colors instead, the same "build it from design tokens, not a
 * fabricated screenshot" approach the Hero visual already takes.
 *
 * Colors below are updated again in TallyVis V2 Phase 2 (marketing
 * redesign, 2026-12) to match the new predominantly-dark marketing site
 * — obsidian background, white heading, one small lime accent dot
 * (matching the Hero's own "one small highlight touch, not a wash of
 * color" rule) — rather than leaving this on Phase 1's light-paper
 * card, which no longer matches what a visitor actually sees on
 * tallyvis.com. Still hardcoded hex, not CSS custom properties:
 * `next/og`'s `ImageResponse` renders with its own isolated Satori
 * engine, which does not resolve CSS variables from
 * `@tallyvis/ui/theme.css` or apps/web's own globals.css — this is the
 * one place in the repo the palette's hex values are necessarily
 * duplicated, not centralized. If the palette changes again, this file
 * must be updated by hand.
 */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 80,
        background: "#101112",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div
          style={{
            width: 20,
            height: 20,
            borderRadius: 9999,
            background: "#C5FA49",
            display: "flex",
          }}
        />
        <span style={{ fontSize: 36, fontWeight: 700, color: "#FFFFFF" }}>Tallyvis</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <span style={{ fontSize: 64, fontWeight: 700, color: "#FFFFFF", lineHeight: 1.1 }}>
          Less time quoting. More time earning.
        </span>
        <span style={{ fontSize: 30, color: "#A1A6A9" }}>
          AI-assisted estimating for window cleaning businesses.
        </span>
      </div>
    </div>,
    { ...size },
  );
}
