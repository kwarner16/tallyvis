import { buttonVariants, Container } from "@tallyvis/ui";
import { Reveal } from "./Reveal";
import { SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — "Section 9: Final
 * conversion." One dominant lime CTA only — the brief explicitly says
 * "Avoid adding competing calls to action," so the prior secondary
 * "See how it works" outline button is removed here (it still exists,
 * unchanged, as Hero's own secondary CTA earlier on the page).
 */
export function FinalCta() {
  return (
    <section id="final-cta" className="bg-graphite py-24">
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
