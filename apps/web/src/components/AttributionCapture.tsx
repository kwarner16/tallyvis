"use client";

import { useEffect } from "react";
import { SITE_URL } from "@/lib/seo";
import {
  appendAttributionParams,
  isAppOriginLink,
  loadOrCaptureFirstTouch,
  readCurrentPageSignals,
  type FirstTouchRecord,
} from "@/lib/attribution";

/**
 * Marketing acquisition attribution capture (SEO Growth Engine phase 2 —
 * see docs/decisions/0044-acquisition-attribution.md). Renders nothing;
 * mounted once in the root layout. Two jobs:
 *
 *   1. On mount, record this browser's first touch (referrer, UTM params,
 *      landing path) into `localStorage`, first-write-wins — see
 *      `loadOrCaptureFirstTouch`.
 *   2. Install a capturing `click` listener that appends that stored
 *      first touch onto any link pointing at the app (app.tallyvis.com)
 *      origin, just before the browser navigates — this is the one
 *      mechanism that carries attribution across the tallyvis.com →
 *      app.tallyvis.com domain boundary, rather than editing every
 *      individual "Start free"/"Log in" link across the site. Only
 *      `<a>` tags are rewritten (Next's `<Link>` already renders a plain
 *      `<a>` for an absolute, different-origin href, so this covers both
 *      uniformly); same-origin navigation within apps/web is untouched.
 *
 * No third-party request, no fingerprinting, no cookie — only a same-
 * origin `localStorage` key this site itself reads back. See the ADR's
 * "Privacy impact" section.
 */
export function AttributionCapture() {
  useEffect(() => {
    let firstTouch: FirstTouchRecord | undefined;
    try {
      const currentPageSignals = readCurrentPageSignals({
        search: window.location.search,
        referrer: document.referrer,
        pathname: window.location.pathname,
        ownHostnames: [new URL(SITE_URL).hostname, window.location.hostname],
      });
      firstTouch = loadOrCaptureFirstTouch(window.localStorage, currentPageSignals);
    } catch (err) {
      // localStorage can throw (private browsing, blocked site data,
      // storage quota) — attribution degrading to "nothing captured" must
      // never affect the page itself.
      console.warn("[AttributionCapture] first-touch capture failed:", err);
      return;
    }

    function onClickCapture(event: MouseEvent) {
      if (!firstTouch) return;
      const anchor = (event.target as Element | null)?.closest("a");
      // `.href` (not `getAttribute("href")`) so a relative path is already
      // resolved to an absolute URL before the origin check below.
      const href = anchor?.href;
      if (!href || !isAppOriginLink(href)) return;
      anchor.setAttribute("href", appendAttributionParams(href, firstTouch));
    }

    document.addEventListener("click", onClickCapture, { capture: true });
    return () => document.removeEventListener("click", onClickCapture, { capture: true });
  }, []);

  return null;
}
