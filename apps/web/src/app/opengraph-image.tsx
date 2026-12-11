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
 * Colors below are the V2 brand palette's literal hex values (TallyVis V2
 * Phase 1 — brand transformation, 2026-12), kept as hardcoded hex rather
 * than CSS custom properties: `next/og`'s `ImageResponse` renders with
 * its own isolated Satori engine, which does not resolve CSS variables
 * from `@tallyvis/ui/theme.css` — this is the one place in the repo the
 * palette's hex values are necessarily duplicated, not centralized. If
 * the palette changes again, this file must be updated by hand to match
 * `packages/ui/src/theme.css`.
 */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#F7F8F5",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: 9999,
              background: "#387B59",
              display: "flex",
            }}
          />
          <span style={{ fontSize: 36, fontWeight: 700, color: "#172B23" }}>Tallyvis</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <span style={{ fontSize: 64, fontWeight: 700, color: "#172B23", lineHeight: 1.1 }}>
            Turn customer photos into quotes.
          </span>
          <span style={{ fontSize: 30, color: "#52635B" }}>
            AI-assisted estimating for window cleaning businesses.
          </span>
        </div>
      </div>
    ),
    { ...size },
  );
}
