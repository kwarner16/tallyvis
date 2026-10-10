import { NextResponse } from "next/server";
import { getDb, runGrowthDiscoverSweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). See
 * growth-qualify/route.ts's own comment for the shape every Growth
 * Engine cron route shares. Inert under the default `manual` lead
 * discovery provider (returns zero results); does real work only when
 * `LEAD_DISCOVERY_PROVIDER=hunter` and a campaign has discovery
 * criteria configured.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthDiscoverSweep(getDb(), `cron-discover-${Date.now()}`);
  return NextResponse.json(result);
}
