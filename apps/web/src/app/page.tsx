import type { Metadata } from "next";
import { IntroducingTallyvis } from "@/components/IntroducingTallyvis";
import { ProductDashboardSection } from "@/components/ProductDashboardSection";
import { BuiltInIntelligence } from "@/components/BuiltInIntelligence";
import { LiveEstimating } from "@/components/LiveEstimating";
import { CustomerWorkflow } from "@/components/CustomerWorkflow";
import { Industries } from "@/components/Industries";
import { Pricing } from "@/components/Pricing";
import { Faq } from "@/components/Faq";
import { FinalCta } from "@/components/FinalCta";
import { JsonLdScript, softwareApplicationJsonLd } from "@/lib/structuredData";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — homepage
 * rebalanced to a 43/47/8/2 dark/light/green/lime distribution per the
 * owner's "too dark" feedback on Phase 2, and reordered into:
 *
 *   Nav (white) -> Introducing TallyVis (white, NEW, brand-first, owns
 *   the page's one <h1>) -> Living product dashboard (obsidian) ->
 *   Built-in intelligence (soft white, NEW — replaces the removed
 *   PropertyScanning house-scanning section entirely) -> Live estimating
 *   engine (obsidian, unchanged) -> Automated customer workflow (white,
 *   was forest) -> Industries (soft white, was obsidian) -> Pricing
 *   (graphite, unchanged) -> FAQ (white, was obsidian) -> Final
 *   conversion (deep forest — the brief's one approved forest section,
 *   relocated here) -> Footer (obsidian).
 *
 * See the implementation report for exactly which Phase 2 sections were
 * removed, converted, or left unchanged, and why.
 */
export const metadata: Metadata = {
  title: "AI-Assisted Window Cleaning Estimates From Customer Photos",
  description:
    "Tallyvis embeds on your window cleaning website, analyzes the photos your customers upload, and turns them into an estimate — priced using your own rules, reviewed before it reaches a customer.",
  alternates: { canonical: "/" },
};

export default function Home() {
  return (
    <>
      <JsonLdScript data={softwareApplicationJsonLd()} />
      <IntroducingTallyvis />
      <ProductDashboardSection />
      <BuiltInIntelligence />
      <LiveEstimating />
      <CustomerWorkflow />
      <Industries />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  );
}
