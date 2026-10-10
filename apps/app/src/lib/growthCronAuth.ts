import { NextResponse } from "next/server";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md, adjustment #1). The
 * one shared gate every `/api/cron/growth-*` route calls first — Vercel
 * invokes a configured cron job with `Authorization: Bearer
 * ${CRON_SECRET}` (see Vercel's own Cron Jobs docs). Returns a 401
 * `NextResponse` if the header is missing/wrong (the caller returns it
 * immediately), or `null` if the request is authorized.
 */
export function verifyGrowthCronAuth(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 501 });
  }
  const header = request.headers.get("authorization");
  if (header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
