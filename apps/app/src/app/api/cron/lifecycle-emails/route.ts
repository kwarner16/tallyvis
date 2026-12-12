import { NextResponse } from "next/server";
import { getDb, runLifecycleEmailSweep } from "@tallyvis/api";
import { verifyGrowthCronAuth } from "@/lib/growthCronAuth";

/**
 * TallyVis V2 Phase 4 (2026-12) — the customer lifecycle email sweep
 * (welcome is sent directly at signup, not here — see
 * `services/lifecycleEmails.ts`'s own comment). Reuses the exact same
 * `CRON_SECRET` bearer-token auth every `/api/cron/growth-*` route
 * already uses (`verifyGrowthCronAuth`'s name is historical — the check
 * itself is generic, reads one shared env var, not anything
 * growth-engine-specific).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const unauthorized = verifyGrowthCronAuth(request);
  if (unauthorized) return unauthorized;

  const results = await runLifecycleEmailSweep(getDb());
  return NextResponse.json({ results });
}
