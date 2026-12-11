import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/**
 * Phase 15 SEO foundation, updated across TallyVis V2 Phase 1 (brand
 * palette), Phase 2 (marketing redesign), and Phase 2.1 (2026-12, final
 * visual refinement — this pass). `next/og`'s `ImageResponse` renders
 * with its own isolated Satori engine: it cannot resolve CSS custom
 * properties from `@tallyvis/ui/theme.css`/globals.css (hex values below
 * are necessarily duplicated, not centralized — update by hand if the
 * palette changes again) and cannot reference a `public/` asset by a
 * plain `/brand/...` URL at render time either, so the official logo PNG
 * is read from disk and inlined as a base64 data URI — the standard
 * `next/og` pattern for embedding a real image rather than redrawing it
 * in CSS. Uses the SAME transparent asset `Logo.tsx` uses (see
 * `public/brand/tallyvis-logo-transparent.png`'s own header comment for
 * where it came from).
 */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const logoPath = path.join(process.cwd(), "public", "brand", "tallyvis-logo-transparent.png");
  const logoBuffer = await readFile(logoPath);
  const logoDataUri = `data:image/png;base64,${logoBuffer.toString("base64")}`;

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
      {/* eslint-disable-next-line @next/next/no-img-element -- next/og's Satori renderer requires a plain <img>, not next/image */}
      <img src={logoDataUri} width={218} height={78} alt="Tallyvis" />
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <span style={{ fontSize: 60, fontWeight: 700, color: "#FFFFFF", lineHeight: 1.15 }}>
          A smarter way to run your service business.
        </span>
        <span style={{ fontSize: 30, color: "#A1A6A9" }}>
          AI-assisted estimating for window cleaning businesses.
        </span>
      </div>
    </div>,
    { ...size },
  );
}
