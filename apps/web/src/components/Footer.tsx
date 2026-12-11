import Link from "next/link";
import { Container } from "@tallyvis/ui";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 10:
 * Footer." Restyled obsidian; every link preserved exactly (functional
 * legal/support routes, industry SEO pages) — only colors changed. The
 * "Contact" heading is relabeled "Support" to match the brief's naming,
 * pointing at the same real /contact route — no new page was invented.
 */
const PRODUCT_LINKS = [
  { label: "Product", href: "/#property-scanning" },
  { label: "How It Works", href: "/#live-estimating" },
  { label: "Industries", href: "/#industries" },
  { label: "Pricing", href: "/#pricing" },
  { label: "AI Window Cleaning Estimator", href: "/ai-window-cleaning-estimator" },
  { label: "Quote Software", href: "/window-cleaning-quote-software" },
  { label: "Free Pricing Calculator", href: "/tools/window-cleaning-estimate-calculator" },
  { label: "Guides", href: "/guides" },
  { label: "Install Guide", href: "/install" },
  { label: "Creator Program", href: "/creators" },
  { label: "About", href: "/about" },
];

const LEGAL_LINKS = [
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
  { label: "Manage Your Data", href: "/data" },
];

export function Footer() {
  return (
    <footer className="border-t border-dark-line bg-obsidian">
      <Container className="grid gap-10 py-16 sm:grid-cols-2 md:grid-cols-4">
        <div className="flex flex-col gap-3 sm:col-span-2 md:col-span-1">
          <span className="flex items-center gap-2 text-base font-semibold tracking-tight text-white">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-on-dark" />
            Tallyvis
          </span>
          <p className="max-w-xs text-sm text-silver">Your job. Seen differently.</p>
        </div>

        <nav aria-label="Footer product" className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-silver">Product</p>
          {PRODUCT_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm text-silver transition-colors hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <nav aria-label="Footer support" className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-silver">Support</p>
          <Link href="/contact" className="text-sm text-silver transition-colors hover:text-white">
            Contact
          </Link>
        </nav>

        <nav aria-label="Footer legal" className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-silver">Legal</p>
          {LEGAL_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm text-silver transition-colors hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </Container>

      <Container className="border-t border-dark-line py-6">
        <p className="text-xs text-silver">
          &copy; {new Date().getFullYear()} Tallyvis. Early-stage product &mdash; details subject to
          change.
        </p>
      </Container>
    </footer>
  );
}
