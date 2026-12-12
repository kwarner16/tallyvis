"use client";

import { getTrialDaysForNewSubscription } from "@tallyvis/config";
import { Container, buttonVariants } from "@tallyvis/ui";
import { Logo } from "./Logo";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — new
 * "Section 2: Introducing TallyVis." Brand-first introduction before any
 * product demonstration, built around the official logo asset (see
 * Logo.tsx). Pure white, deliberately compact (no large visual asset of
 * its own) so the value proposition and primary CTA stay within a
 * reasonable first viewport.
 *
 * TallyVis V2 Phase 3 (2026-12): the trial-terms line below was withheld
 * through Phase 2/2.1 (brief: "Do not advertise unimplemented trial
 * terms") because the real signup path required a card. It's restored
 * here now that it's genuinely true: `services/auth.ts`'s `signUp`/
 * `services/googleAuth.ts`'s Google signup path grant a real, no-card
 * 30-day trial automatically (`startTrialForNewBusiness`) — no Stripe
 * Checkout, no card, in the signup flow itself.
 */
const trialDays = getTrialDaysForNewSubscription();
function handleExploreClick(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  const target = document.getElementById("live-estimating");
  if (!target) return;
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
}

export function IntroducingTallyvis() {
  return (
    <section id="introducing-tallyvis" className="bg-white py-20 sm:py-28">
      <Container className="flex flex-col items-center gap-8 text-center">
        <Reveal className="flex flex-col items-center gap-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong">
            Introducing
          </p>
          <Logo className="h-12 w-auto sm:h-16" priority />
          <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-5xl">
            A smarter way to run your service business.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-ink-soft">
            Intelligent estimating, connected customer experiences and less time spent behind a
            desk.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href={SIGNUP_URL} className={buttonVariants({ variant: "highlight" })}>
              Build my free estimator
            </a>
            <a
              href="#live-estimating"
              onClick={handleExploreClick}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-line px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2"
            >
              Explore TallyVis
            </a>
          </div>
          <p className="text-sm font-medium text-ink-soft">
            {trialDays} days free · No credit card · No contracts
          </p>
        </Reveal>
      </Container>
    </section>
  );
}
