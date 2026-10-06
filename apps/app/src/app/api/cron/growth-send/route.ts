import { NextResponse } from "next/server";
import { getDb, runGrowthSendSweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/**
 * Autonomous Growth Engine, Phase 1 — the one route that can actually
 * send email. `runGrowthSendSweep` claims due `growth_touches` rows via
 * their own `FOR UPDATE SKIP LOCKED` mechanism (not the generic
 * `growth_jobs` queue — see services/growthCron.ts's own comment for
 * why) and re-checks `evaluateOutboundEligibility` immediately before
 * each send. Safe to invoke concurrently or twice in a row.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthSendSweep(getDb(), `cron-send-${Date.now()}`);
  return NextResponse.json(result);
}
