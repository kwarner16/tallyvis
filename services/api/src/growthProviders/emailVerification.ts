import { resolveMx } from "node:dns/promises";
import { GrowthProviderError } from "./types";
import { hunterVerifyEmail, type HunterVerifierStatus } from "./hunterClient";
import type { GrowthEmailVerificationResult } from "@tallyvis/config";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). Spec section 5: never
 * send to an address classified "invalid"; "risky"/"unknown" default to
 * NOT sendable (conservative). `heuristicProvider` — syntax + a real DNS
 * MX-record lookup for the domain — is NOT a paid verification API (no
 * mailbox-existence check, no disposable-domain list, no SMTP
 * handshake); it only proves "this domain can plausibly receive mail."
 * Phase 2 (ADR 0045) adds `hunterProvider`, a real paid verification
 * API, mapped conservatively below.
 */

export interface EmailVerificationProvider {
  readonly name: string;
  verify(email: string): Promise<GrowthEmailVerificationResult>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const heuristicProvider: EmailVerificationProvider = {
  name: "heuristic",
  async verify(email) {
    if (!EMAIL_PATTERN.test(email)) return "invalid";
    const domain = email.split("@")[1];
    if (!domain) return "invalid";
    try {
      const records = await resolveMx(domain);
      return records.length > 0 ? "risky" : "invalid";
    } catch {
      // NXDOMAIN/ENOTFOUND/timeout — can't prove the domain can receive
      // mail. "unknown" rather than "invalid": a transient DNS failure
      // must never permanently misclassify a real address.
      return "unknown";
    }
  },
};

/**
 * Mapping, conservative by design (spec section 5 of the Phase 2
 * brief): only Hunter's unambiguous "valid" becomes our "valid".
 * "invalid"/"disposable" both become our "invalid" (never send).
 * "accept_all"/"webmail"/"unknown" all become our "risky" — held for
 * manual review by the existing `GROWTH_SENDABLE_VERIFICATION_RESULTS`
 * policy (only "valid" is sendable), never auto-escalated to "valid"
 * even though a webmail address is often a legitimate small-business
 * owner's real inbox.
 */
export function mapHunterStatus(status: HunterVerifierStatus): GrowthEmailVerificationResult {
  if (status === "valid") return "valid";
  if (status === "invalid" || status === "disposable") return "invalid";
  if (status === "unknown") return "unknown";
  return "risky"; // accept_all, webmail
}

const hunterProvider: EmailVerificationProvider = {
  name: "hunter",
  async verify(email) {
    const { status } = await hunterVerifyEmail(email);
    return mapHunterStatus(status);
  },
};

function resolveEmailVerificationProvider(): EmailVerificationProvider {
  const selected = process.env.EMAIL_VERIFICATION_PROVIDER?.trim() || "heuristic";
  if (selected === "heuristic") return heuristicProvider;
  if (selected === "hunter") return hunterProvider;
  throw new GrowthProviderError(
    `Unknown EMAIL_VERIFICATION_PROVIDER "${selected}". Expected "heuristic" or "hunter".`,
    "not-configured",
  );
}

export function isUsingHeuristicEmailVerification(): boolean {
  return resolveEmailVerificationProvider().name === "heuristic";
}

export async function verifyEmailAddress(email: string): Promise<{ result: GrowthEmailVerificationResult; provider: string }> {
  const provider = resolveEmailVerificationProvider();
  const result = await provider.verify(email);
  return { result, provider: provider.name };
}
