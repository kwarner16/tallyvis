"use client";

import { useState } from "react";
import Link from "next/link";
import type { Business } from "@tallyvis/types";
import { buttonVariants, cn } from "@tallyvis/ui";
import { buildIframeSnippet, buildScriptSnippet } from "@/lib/embedSnippets";
import { checkWebsiteInstallStatusAction } from "@/lib/businessActions";
import { INSTALL_GUIDE_URL } from "@/lib/urls";

/**
 * Phase 14 — "Website → Install Tallyvis" (see
 * docs/decisions/0016-onboarding-billing-embed.md), rebuilt in Phase 15
 * (docs/decisions/0028-mobile-sms-embed-and-growth-updates.md) into a
 * platform picker, and extended again (see
 * docs/decisions/0047-self-serve-activation-foundation.md's "Phase 2"
 * addendum) with Wix, Squarespace, and Webflow, plus a recommended-path
 * callout and a one-shot "check now" install-status refresh. Everything
 * here reads from the business's own record loaded server-side (see the
 * page.tsx wrapping this) — nothing is fetched by businessId from the
 * client.
 */

type PlatformKey = "wordpress" | "wix" | "squarespace" | "shopify" | "webflow" | "godaddy" | "custom" | "iframe";

interface PlatformGuide {
  label: string;
  snippetKind: "script" | "iframe";
  steps: string[];
  /** May include "REQUIRES HUMAN PLATFORM TEST" for a platform not yet confirmed against a real account — see CLAUDE.md's rule on labeling unverified work, and apps/web's /install page, which carries the same caveats for the platforms it shares with this picker. */
  note?: string;
}

const PLATFORM_GUIDES: Record<PlatformKey, PlatformGuide> = {
  wordpress: {
    label: "WordPress",
    snippetKind: "script",
    steps: [
      "In the WordPress block editor, add a “Custom HTML” block wherever you want the estimator to appear.",
      "Paste the snippet below into that block.",
      "Publish or update the page.",
    ],
    note: "Some WordPress.com plans strip raw <script> tags from Custom HTML blocks — if the estimator doesn't appear after publishing, switch to the Iframe tab instead.",
  },
  wix: {
    label: "Wix",
    snippetKind: "iframe",
    steps: [
      "In the Wix Editor, add an “Embed” element (Wix calls this “Embed Code” / “Custom Embeds”) wherever you want the estimator.",
      "Paste the iframe snippet below into it — Wix's embed element is iframe-based, so the iframe snippet is the reliable choice here.",
      "Publish your site.",
    ],
    note: "Wix's embed element runs inside its own sandboxed frame, so the iframe snippet is the reliable choice here — REQUIRES HUMAN PLATFORM TEST on your specific plan.",
  },
  squarespace: {
    label: "Squarespace",
    snippetKind: "script",
    steps: [
      "Add a “Code Block” (Squarespace's custom-HTML element) to the page section where you want the estimator.",
      "Paste the snippet below into the Code Block.",
      "Save and publish.",
    ],
    note: "If the estimator doesn't appear, try the Iframe tab instead — some Squarespace plans restrict script execution inside Code Blocks. REQUIRES HUMAN PLATFORM TEST on your specific plan.",
  },
  shopify: {
    label: "Shopify",
    snippetKind: "script",
    steps: [
      "In your Shopify theme editor, add a “Custom Liquid” section (or an app-embed block) wherever you want the estimator.",
      "Paste the snippet below into it.",
      "Save and publish your theme.",
    ],
    note: "If your theme blocks script execution in that section, switch to the Iframe tab — it works the same way across every Shopify theme.",
  },
  webflow: {
    label: "Webflow",
    snippetKind: "script",
    steps: [
      "Add an “Embed” element from Webflow's Add panel to the section where you want the estimator.",
      "Paste the snippet below into the embed element's code editor.",
      "Publish your site.",
    ],
    note: "Webflow's Embed element runs scripts directly on the published site, so the script snippet works as-is. REQUIRES HUMAN PLATFORM TEST to confirm.",
  },
  godaddy: {
    label: "GoDaddy",
    snippetKind: "iframe",
    steps: [
      "In GoDaddy Website Builder, add an “Embed” or “HTML” section wherever you want the estimator.",
      "Paste the iframe snippet below into it.",
      "Publish your site.",
    ],
    note: "GoDaddy's HTML embed block commonly strips <script> tags depending on your plan, so the iframe snippet is the most reliable option here — REQUIRES HUMAN PLATFORM TEST on your specific plan.",
  },
  custom: {
    label: "Custom website",
    snippetKind: "script",
    steps: [
      "Open your site's HTML, or your site builder's “Custom code”/“Embed” feature.",
      "Paste the snippet below wherever you want the estimator to appear (just before </body> works well).",
      "Save and publish.",
    ],
  },
  iframe: {
    label: "Iframe (works almost anywhere)",
    snippetKind: "iframe",
    steps: [
      "Use this if your website only accepts a URL, or a plain iframe/HTML block with no <script> tags allowed.",
      "Paste the snippet below wherever you want the estimator to appear.",
    ],
  },
};

const PLATFORM_ORDER: PlatformKey[] = [
  "wordpress",
  "wix",
  "squarespace",
  "shopify",
  "webflow",
  "godaddy",
  "custom",
  "iframe",
];

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function WebsiteInstallClient({ business, appOrigin }: { business: Business; appOrigin: string }) {
  const [platform, setPlatform] = useState<PlatformKey>("wordpress");
  const [copied, setCopied] = useState(false);
  const [embedLastSeenAt, setEmbedLastSeenAt] = useState(business.embedLastSeenAt);
  const [checking, setChecking] = useState(false);

  const guide = PLATFORM_GUIDES[platform];
  const snippet =
    guide.snippetKind === "iframe"
      ? buildIframeSnippet(appOrigin, business.publicEmbedId)
      : buildScriptSnippet(appOrigin, business.publicEmbedId);
  // `?preview=1` — TallyVis V2 Phase 4 — distinguishes THIS dashboard
  // preview iframe from a real third-party `embed.js`-created one, both
  // of which load the exact same `/embed/[embedId]` URL inside an
  // iframe. Without it, this page's own preview below would itself
  // satisfy the "genuinely loaded inside an iframe" signal
  // `embed_first_external_load_at` exists to require — see migration
  // 0029's own comment and `/embed/[embedId]/page.tsx`.
  const previewUrl = `${appOrigin}/embed/${business.publicEmbedId}?preview=1`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable (e.g. insecure context) — the snippet is still selectable/copyable by hand.
    }
  }

  async function handleCheckStatus() {
    setChecking(true);
    const result = await checkWebsiteInstallStatusAction();
    if (result.ok) setEmbedLastSeenAt(result.data.embedLastSeenAt);
    setChecking(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Add Tallyvis to your website
        </h1>
        <p className="text-ink-soft">
          Pick your website below, copy one snippet, and paste it in — no rebuild, no code to write.
        </p>
        <a
          href={INSTALL_GUIDE_URL}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-accent-strong hover:underline"
        >
          View the full installation guide →
        </a>
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6" data-tour="website-platform-picker">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Choose your website
        </p>
        <p className="mb-3 text-xs text-ink-faint">
          Not sure, or your platform isn&rsquo;t listed? Choose <span className="font-medium text-ink-soft">Iframe</span> — it&rsquo;s the simplest option and works almost anywhere.
        </p>
        <div
          role="tablist"
          aria-label="Website platform"
          className="flex flex-wrap gap-2"
        >
          {PLATFORM_ORDER.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={platform === key}
              onClick={() => setPlatform(key)}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                platform === key
                  ? "border-accent-strong bg-accent-strong text-accent-foreground"
                  : "border-line bg-paper text-ink-soft hover:border-accent-strong hover:text-ink",
              )}
            >
              {PLATFORM_GUIDES[key].label}
            </button>
          ))}
        </div>

        <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-4 text-sm text-ink-soft">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {guide.note ? <p className="mt-3 text-xs text-ink-faint">{guide.note}</p> : null}

        <div className="mt-4 mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            {guide.snippetKind === "iframe" ? "Iframe snippet" : "Script snippet"}
          </p>
          <button
            type="button"
            onClick={handleCopy}
            className={buttonVariants({ variant: "outline", className: "shrink-0" })}
          >
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg bg-ink px-4 py-3 text-xs text-paper">
          <code>{snippet}</code>
        </pre>
        <p className="mt-3 text-xs text-ink-faint">
          Your unique embed identifier: <span className="font-mono">{business.publicEmbedId}</span> —
          this is public by design (it appears in your website&rsquo;s HTML), but it can never be used
          to access your dashboard, pricing configuration, or customer data.
        </p>
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">Preview</p>
        <div className="overflow-hidden rounded-xl border border-line">
          <iframe src={previewUrl} title="Estimator preview" className="h-[640px] w-full" />
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Embed status</p>
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={checking}
            className={buttonVariants({ variant: "outline", className: "shrink-0" })}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
        </div>
        {checking ? (
          <p className="mt-2 text-sm text-ink-faint">Checking…</p>
        ) : embedLastSeenAt ? (
          <div className="mt-2 flex flex-col gap-1">
            <p className="text-sm text-ink-soft">
              <span className="font-medium text-accent-strong">✓ Your embed id resolves correctly</span>{" "}
              — it last loaded {formatRelativeTime(embedLastSeenAt)}.
            </p>
            <p className="text-xs text-ink-faint">
              This also counts the live preview above, so it can&rsquo;t by itself confirm you&rsquo;ve
              pasted the snippet on your real website. Submitting a real test estimate below is the
              actual proof — and it&rsquo;s what activates your account.
            </p>
          </div>
        ) : (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-sm text-ink-faint">
              Not detected yet — unusual, since even this page&rsquo;s own preview above should have
              triggered it. If it stays this way, your embed id below may have been copied
              incorrectly.
            </p>
            <p className="text-xs text-ink-faint">
              Still stuck? Reach out and Kyle will personally help you get it working.
            </p>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">Test it</p>
        <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-sm text-ink-soft">
          <li>
            Paste the snippet above into a page on your website (or any test HTML page) — or just use
            the live preview above, which is the exact same estimator.
          </li>
          <li>Run through it like a real customer would, with real or made-up photos and details.</li>
          <li>
            It&rsquo;s safe to submit — this is your actual estimator, so it creates a real quote on
            your dashboard, just like a customer&rsquo;s would.
          </li>
          <li>
            Open{" "}
            <Link href="/dashboard/quotes" className="font-medium text-accent-strong hover:underline">
              Quotes
            </Link>{" "}
            to see it. That&rsquo;s the real proof it works — it&rsquo;s also what marks your account
            active. It&rsquo;s fine to leave the quote there, or mark it &ldquo;Declined&rdquo; to
            clear it from your active list — either way, it won&rsquo;t affect billing.
          </li>
          <li>
            When you&rsquo;re ready, paste the snippet onto your real website too, so actual customers
            can reach it the same way.
          </li>
        </ol>
      </div>
    </div>
  );
}
