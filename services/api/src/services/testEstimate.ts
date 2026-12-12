import { calculateEstimate } from "@tallyvis/pricing";
import type { Estimate, PropertyImage } from "@tallyvis/types";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { markTestEstimateCompleted } from "../repositories/businesses";
import { analyzePropertyForBusiness, type AnalyzePropertyResult } from "./aiAnalysis";
import { getActiveConfigurationForBusiness } from "./pricing";

/**
 * TallyVis V2 Phase 4 (2026-12) — "Run a test estimate," the installation-
 * verification action for the setup wizard's publish step (see
 * docs/decisions/0050's "Hosted estimator and embed installation
 * verification" section). Runs a GENUINELY REAL round trip — the same
 * `analyzePropertyForBusiness` AI call and the same `calculateEstimate`
 * pricing engine a real customer's estimate would use, against this
 * business's own real, currently-active configuration — specifically so
 * "it worked" here means the estimator is actually configured
 * correctly, not a canned success message.
 *
 * Deliberately does NOT call `createQuote`/`createQuotePublic` — no
 * `customers` or `quotes` row is ever created from this (see
 * CLAUDE.md's "Distinguish synthetic test activity from real business
 * activity" and the brief's own "Do not automatically create a real
 * customer quote merely to mark onboarding complete"). The business's
 * real AI usage allowance IS still consumed by the real analysis call
 * this makes — a test estimate is a genuine attempt against the real
 * provider, not a free/exempt path, and `aiAnalysis.ts`'s own usage
 * ledger has no concept of "this one doesn't count."
 */
export interface TestEstimateInput {
  images: PropertyImage[];
  property: { stories?: number; address?: string };
}

export interface TestEstimateResult {
  estimate: Estimate;
  analysis: AnalyzePropertyResult["analysis"];
}

export async function runTestEstimate(
  db: Queryable,
  session: AuthSession,
  input: TestEstimateInput,
): Promise<TestEstimateResult> {
  const analysisResult = await analyzePropertyForBusiness(db, session, input);
  const configuration = await getActiveConfigurationForBusiness(db, session.businessId);
  const estimate = calculateEstimate(
    analysisResult.analysis.characteristics,
    configuration,
    analysisResult.analysis.metadata.confidence,
  );

  await markTestEstimateCompleted(db, session.businessId);

  return { estimate, analysis: analysisResult.analysis };
}
