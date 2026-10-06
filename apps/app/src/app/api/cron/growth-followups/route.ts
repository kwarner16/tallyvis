import { NextResponse } from "next/server";
import { getDb, runGrowthFollowUpSweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/** Autonomous Growth Engine, Phase 1 — see growth-qualify/route.ts's own comment for the shape every one of these six routes shares. */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthFollowUpSweep(getDb(), `cron-followups-${Date.now()}`);
  return NextResponse.json(result);
}
