import { NextResponse } from "next/server";
import { getDb, runGrowthQueueSweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/** Autonomous Growth Engine, Phase 1 — see growth-qualify/route.ts's own comment for the shape every one of these six routes shares. */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthQueueSweep(getDb(), `cron-queue-${Date.now()}`);
  return NextResponse.json(result);
}
