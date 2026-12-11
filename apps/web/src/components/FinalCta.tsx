import { buttonVariants, Container } from "@tallyvis/ui";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 — "Section 10: Final conversion." Phase 2.1 (2026-12 final
 * visual refinement) moves this from graphite to deep forest
 * (`bg-charcoal-900`, exactly `#172B23`) — the brief's ONE approved
 * forest section, relocated here from the old Customer Workflow section
 * (now white, see CustomerWorkflow.tsx). One dominant lime CTA only — the
 * brief explicitly says "Avoid adding competing calls to action," so no
 * secondary button appears here (the secondary CTA now lives earlier, in
 * `IntroducingTallyvis.tsx`'s "Explore TallyVis").
 */
export function FinalCta() {
  return (
    <section id="final-cta" className="bg-charcoal-900 py-24">
      <Container>
        <Reveal className="mx-auto flex max-w-xl flex-col items-center gap-6 text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Let your website do the quoting.
          </h2>
          <p className="text-lg text-silver">
            Install TallyVis once. Every visitor after that gets a real, business-priced estimate
            without you lifting a finger.
          </p>
          <a href={SIGNUP_URL} className={buttonVariants({ variant: "highlight" })}>
            Build my free estimator
          </a>
        </Reveal>
      </Container>
    </section>
  );
}
