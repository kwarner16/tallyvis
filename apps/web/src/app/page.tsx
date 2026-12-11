import type { Metadata } from "next";
import { Hero } from "@/components/Hero";
import { PropertyScanning } from "@/components/PropertyScanning";
import { LiveEstimating } from "@/components/LiveEstimating";
import { CustomerWorkflow } from "@/components/CustomerWorkflow";
import { Industries } from "@/components/Industries";
import { Pricing } from "@/components/Pricing";
import { Faq } from "@/components/Faq";
import { FinalCta } from "@/components/FinalCta";
import { JsonLdScript, softwareApplicationJsonLd } from "@/lib/structuredData";

/**
 * TallyVis V2 Phase 2 (marketing redesign, 2026-12) — homepage rebuilt
 * around the brief's required customer narrative (show the outcome ->
 * explain the intelligence -> demonstrate estimating -> explain the
 * automated journey -> show industries -> present pricing -> resolve
 * objections -> convert). 9 sections, down from the previous 13 — see
 * the implementation report for exactly which old sections were
 * retired, merged into a new section's copy, or kept as-is.
 *
 * Phase 15 SEO foundation (see
 * docs/decisions/0028-mobile-sms-embed-and-growth-updates.md) — metadata
 * unchanged by this redesign.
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
      <Hero />
      <PropertyScanning />
      <LiveEstimating />
      <CustomerWorkflow />
      <Industries />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  );
}
