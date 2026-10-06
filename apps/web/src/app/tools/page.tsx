import type { Metadata } from "next";
import Link from "next/link";
import { Container, Eyebrow } from "@tallyvis/ui";

const PATH = "/tools";
const TITLE = "Free Tools";
const DESCRIPTION = "Free, no-signup-required calculators for window cleaning businesses.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
};

const TOOLS = [
  {
    href: "/tools/window-cleaning-estimate-calculator",
    title: "Window Cleaning Estimate Calculator",
    description: "Plug in window count, stories, screens, and your own rates for an instant, itemized estimate.",
  },
];

export default function ToolsIndexPage() {
  return (
    <section className="bg-paper py-16 sm:py-24">
      <Container className="mx-auto flex max-w-3xl flex-col gap-10">
        <div className="flex flex-col gap-3">
          <Eyebrow>Tools</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{TITLE}</h1>
          <p className="text-base leading-relaxed text-ink-soft">{DESCRIPTION}</p>
        </div>

        <div className="flex flex-col divide-y divide-line border-y border-line">
          {TOOLS.map((tool) => (
            <Link key={tool.href} href={tool.href} className="group flex flex-col gap-1.5 py-6">
              <h2 className="text-lg font-semibold text-ink group-hover:text-accent-strong">{tool.title}</h2>
              <p className="text-sm leading-relaxed text-ink-soft">{tool.description}</p>
            </Link>
          ))}
        </div>
      </Container>
    </section>
  );
}
