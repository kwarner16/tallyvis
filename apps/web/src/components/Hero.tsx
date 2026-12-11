import Link from "next/link";
import { Container, buttonVariants } from "@tallyvis/ui";
import { LivingDashboard } from "./LivingDashboard";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — homepage hero,
 * "Section 2" of the brief: the most important visual on the site, built
 * around approved visualization concept D (the living product dashboard,
 * see LivingDashboard.tsx). Obsidian background, confident white
 * typography, one small green eyebrow accent — never a whole paragraph
 * or heading in green, per the brief's explicit color-usage rule.
 *
 * Trial terms ("30 days free · No credit card · No contracts") are
 * DELIBERATELY NOT shown here — the brief says to display this only "once
 * the corresponding commercial functionality is implemented and
 * verified." The real, current, Stripe-verified signup path
 * (`packages/config/src/trial.ts`, `services/subscriptions.ts`'s
 * `createCheckoutSessionForPlan`) requires a card at signup — "No credit
 * card" would be a false claim about the actual product today. See the
 * implementation report's decisions section.
 */
export function Hero() {
  return (
    <section className="border-b border-dark-line bg-obsidian py-20 sm:py-28">
      <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <Reveal className="flex flex-col gap-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-on-dark">
            For service businesses
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Less time quoting. More time earning.
          </h1>
          <p className="max-w-lg text-lg leading-relaxed text-silver">
            TallyVis embeds on your website and turns the photos your customers upload into a
            preliminary estimate — analyzed by AI, priced entirely by your own rules.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href={SIGNUP_URL} className={buttonVariants({ variant: "highlight" })}>
              Build my free estimator
            </a>
            <Link
              href="#property-scanning"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-dark-line-strong px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:border-silver focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian"
            >
              Explore demo
            </Link>
          </div>
        </Reveal>

        <Reveal delayMs={120}>
          <LivingDashboard />
        </Reveal>
      </Container>
    </section>
  );
}
