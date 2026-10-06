import { NextResponse } from "next/server";
import { getDb, runGrowthQualifySweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). A thin
 * CRON_SECRET-verified trigger — all real logic lives in
 * `runGrowthQualifySweep` (services/api), which claims a bounded batch
 * of `qualify_lead` jobs via the durable `growth_jobs` queue. This route
 * never scans/mutates business rows directly.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthQualifySweep(getDb(), `cron-qualify-${Date.now()}`);
  return NextResponse.json(result);
}
