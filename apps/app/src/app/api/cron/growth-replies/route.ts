import { NextResponse } from "next/server";
import { getDb, runGrowthRepliesPoll } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/**
 * Autonomous Growth Engine, Phase 1 — polls the inbound-reply provider,
 * extended in Phase 2 (ADR 0045) with a real Gmail implementation.
 * Inert under the default `manual` provider (always returns zero
 * results) — Kyle logs real replies by hand through the admin UI
 * unless `INBOUND_REPLY_PROVIDER=gmail` and a sending account is
 * connected.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await runGrowthRepliesPoll(getDb());
  return NextResponse.json(result);
}
