import type { Metadata } from "next";
import { CreatorApplicationForm } from "@/components/creatorApplications/CreatorApplicationForm";

/**
 * The public Founding Creator Program application page (see
 * docs/decisions/0043-creator-applications.md). Lives in apps/app, not
 * apps/web — this app is the only one with database access (see
 * docs/decisions/0002-app-separation.md), and submitting an application
 * writes a `creator_applications` row. apps/web's `/creators` page links
 * here with a plain absolute URL, the same cross-app linking pattern
 * `urls.ts`'s `ESTIMATOR_URL`/`LOGIN_URL` already use.
 *
 * This is NOT the authenticated dashboard — no `/dashboard` or `/admin`
 * layout wraps it (the root layout is bare; see `app/layout.tsx`), so it
 * is styled by hand to match apps/web's public marketing pages, reusing
 * the same shared theme tokens (`@tallyvis/ui/theme.css`).
 */

const TITLE = "Apply — Founding Creator Program";
const DESCRIPTION =
  "Apply to become a TallyVis Founding Creator: 20% recurring commission on referred customers' first 12 months, complimentary TallyVis while you're active, and a direct line to the team building the product.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: true },
};

const TERMS = [
  {
    title: "20% recurring commission",
    body: "20% recurring commission on eligible collected recurring subscription revenue from each referred paying customer, for that customer's first 12 months.",
  },
  {
    title: "Complimentary TallyVis",
    body: "Complimentary TallyVis access for as long as you remain an active Founding Creator.",
  },
  {
    title: "One content piece a month",
    body: "At least one meaningful, qualifying TallyVis content piece per calendar month while active. Your onboarding month is exempt from this requirement.",
  },
  {
    title: "No growth quotas",
    body: "No minimum views, no follower-growth requirement, and no engagement quota.",
  },
  {
    title: "Your real opinion",
    body: "We want your honest take — Founding Creators are never asked to say anything they don't believe.",
  },
  {
    title: "Your referral link, after onboarding",
    body: "A unique affiliate/referral link is supplied once you're onboarded as a Founding Creator — not automatically at application.",
  },
];

export default function CreatorApplyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <section className="bg-charcoal-950 py-16 text-paper sm:py-24">
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 px-6 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-accent">Founding Creator Program</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">Apply to become a Founding Creator.</h1>
          <p className="text-base text-paper/70 sm:text-lg">
            TallyVis partners with window-cleaning and home-service creators who want a real say in the product, a
            recurring commission, and complimentary access — in exchange for your honest, real opinion.
          </p>
        </div>
      </section>

      <section className="bg-paper-alt py-14 sm:py-20">
        <div className="mx-auto max-w-4xl px-6">
          <h2 className="text-center text-xl font-semibold tracking-tight text-ink sm:text-2xl">Program terms</h2>
          <div className="mx-auto mt-8 grid max-w-3xl gap-5 sm:grid-cols-2">
            {TERMS.map((term) => (
              <div key={term.title} className="rounded-2xl border border-line bg-paper p-5">
                <h3 className="text-sm font-semibold text-ink">{term.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">{term.body}</p>
              </div>
            ))}
          </div>
          <p className="mx-auto mt-8 max-w-2xl text-center text-xs text-ink-faint">
            Commissions follow the Founding Creator Program&rsquo;s existing rules. Acceptance is not guaranteed, and
            Founding Creator availability may be limited — submitting this application does not itself grant
            TallyVis access, an affiliate link, or program acceptance. TallyVis is an early-stage company and does
            not promise any particular level of earnings. Full commission and eligibility terms are set out in the
            program agreement shared with each creator who joins.
          </p>
        </div>
      </section>

      <section className="flex-1 bg-paper py-14 sm:py-20">
        <div className="mx-auto flex max-w-lg flex-col gap-8 px-6">
          <div className="flex flex-col gap-3 text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Tell us about you</h2>
            <p className="text-sm leading-relaxed text-ink-soft">
              Kyle reviews every application personally. Questions first? Reach out directly at{" "}
              <a href="mailto:kyle@tallyvis.com" className="font-medium text-accent-strong hover:underline">
                kyle@tallyvis.com
              </a>
              .
            </p>
          </div>
          <CreatorApplicationForm />
        </div>
      </section>
    </div>
  );
}
