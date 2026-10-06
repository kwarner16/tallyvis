import { GrowthProviderError } from "./types";
import type { PersonalizationFact } from "../repositories/growthLeads";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). Spec section 11 +
 * ADR adjustment #6: generation is a controlled template fill, never
 * unrestricted free-form AI copy in this phase, and a personalization
 * line is only used if a matching `PersonalizationFact` exists — "never
 * invent personalization." The initial sales message follows spec
 * section 12's intent (founder-to-founder, conversational, not
 * hype-heavy) with a small set of controlled variations.
 */

export interface EmailGenerationInput {
  leadType: "sales" | "creator";
  firstName?: string;
  companyName?: string;
  facts: PersonalizationFact[];
  touchNumber: number;
}

export interface GeneratedEmail {
  subject: string;
  body: string;
  /** Which fact strings were actually used — stored on the touch for traceability (adjustment #6). */
  factsUsed: string[];
}

export interface EmailGenerationProvider {
  readonly name: string;
  generate(input: EmailGenerationInput): GeneratedEmail;
}

const BANNED_HYPE_WORDS = ["revolutionary", "game-changing", "guaranteed", "massive roi", "incredible company"];

function assertNoHype(text: string): void {
  const lower = text.toLowerCase();
  for (const word of BANNED_HYPE_WORDS) {
    if (lower.includes(word)) throw new GrowthProviderError(`Generated copy contains a disallowed hype phrase: "${word}".`, "invalid-input");
  }
}

/** The only personalization line this provider will ever emit — and only when a usable fact exists. Never fabricates specifics. */
function personalizationLine(input: EmailGenerationInput): string | { line: string; fact: string } {
  const usable = input.facts.find((f) => f.fact.trim().length > 0);
  if (!usable) {
    return input.leadType === "sales"
      ? `I came across ${input.companyName ?? "your business"} while looking at window cleaning companies in your area.`
      : `I came across ${input.companyName ?? "your channel"} recently.`;
  }
  return { line: `I noticed ${usable.fact}`, fact: usable.fact };
}

const templateProvider: EmailGenerationProvider = {
  name: "template",
  generate(input) {
    const greeting = input.firstName ? `Hi ${input.firstName},` : "Hi,";
    const opener = personalizationLine(input);
    const openerLine = typeof opener === "string" ? opener : opener.line;
    const factsUsed = typeof opener === "string" ? [] : [opener.fact];

    const salesBodies: Record<number, string> = {
      1: `${greeting}\n\n${openerLine}\n\nI'm Kyle, the founder of TallyVis. I've been building an estimator that lets customers upload photos of their home and request a preliminary window-cleaning estimate directly from a company's website.\n\nI'm looking for a few window cleaners willing to try it and tell me what they think.\n\nWould you be interested in checking out the demo?\n\n-- Kyle`,
      2: `${greeting}\n\nJust following up on my note below in case it got buried -- no pressure either way.\n\nIf a quick look at the TallyVis demo would be useful, happy to send the link.\n\n-- Kyle`,
      3: `${greeting}\n\nLast note from me on this -- if now isn't the right time, totally understand. If it's ever useful down the road, feel free to reach out.\n\n-- Kyle`,
    };
    const creatorBodies: Record<number, string> = {
      1: `${greeting}\n\n${openerLine}\n\nI'm Kyle, the founder of TallyVis -- a tool that lets homeowners get a preliminary window-cleaning estimate from photos. We're looking for a few Founding Creators to try it out and share honest feedback with their audience.\n\nWould that be something you'd be open to hearing more about?\n\n-- Kyle`,
      2: `${greeting}\n\nFollowing up in case this got buried -- happy to share more details on the Founding Creator Program if useful.\n\n-- Kyle`,
      3: `${greeting}\n\nLast note from me -- if it's not a fit right now, no worries at all.\n\n-- Kyle`,
    };

    const bodies = input.leadType === "sales" ? salesBodies : creatorBodies;
    const body = bodies[input.touchNumber] ?? bodies[1]!;
    const subject =
      input.touchNumber === 1
        ? input.leadType === "sales"
          ? `Quick question about ${input.companyName ?? "your window cleaning estimates"}`
          : `A quick idea for ${input.companyName ?? "your channel"}`
        : `Following up`;

    assertNoHype(body);
    assertNoHype(subject);

    return { subject, body, factsUsed };
  },
};

function resolveEmailGenerationProvider(): EmailGenerationProvider {
  const selected = process.env.EMAIL_GENERATION_PROVIDER?.trim() || "template";
  if (selected === "template") return templateProvider;
  throw new GrowthProviderError(
    `Unknown EMAIL_GENERATION_PROVIDER "${selected}". No live-LLM generation provider is configured in this environment -- expected "template".`,
    "not-configured",
  );
}

export function generateGrowthEmail(input: EmailGenerationInput): GeneratedEmail {
  return resolveEmailGenerationProvider().generate(input);
}
