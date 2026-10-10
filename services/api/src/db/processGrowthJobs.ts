/**
 * `pnpm --filter @tallyvis/api growth:process-jobs [--include-discover]`
 *
 * Local-development job-processing command for the Growth Engine (see
 * docs/decisions/0046-growth-engine-evidence-grounded-qualification.md).
 * Vercel Cron does not execute under `pnpm dev` — nothing else running
 * locally ever claims a pending `growth_jobs` row, which is why
 * discovered leads previously sat at "Discovered"/"Not Yet Scored"
 * indefinitely in local development (see that ADR's diagnostic note).
 *
 * This script calls the EXACT SAME sweep functions
 * (`services/growthCron.ts`) every `/api/cron/growth-*` route calls —
 * same claim/lease/complete/fail mechanics, same rollout-mode and
 * `evaluateOutboundEligibility` gating, nothing bypassed and nothing
 * duplicated. It is not a second job-processing architecture; it is a
 * second CALLER of the one that already exists, so a Growth Engine
 * change only ever has to be correct in one place.
 *
 * `discover_leads` is EXCLUDED by default — discovery calls a real,
 * metered Hunter.io API, and this script is meant to be run often
 * during local development; pass `--include-discover` to also run it.
 *
 * Requires DATABASE_URL (or DIRECT_URL) in the environment, same as
 * every other script in this directory.
 */
import { Pool } from "pg";
import { poolQueryable } from "./pg/client";
import {
  runGrowthQualifySweep,
  runGrowthVerifySweep,
  runGrowthQueueSweep,
  runGrowthDiscoverSweep,
  runGrowthFollowUpSweep,
  runGrowthSendSweep,
  runGrowthRepliesPoll,
} from "../services/growthCron";

function requireConnectionString(): string {
  const url = process.env.DATABASE_URL ?? process.env.DIRECT_URL;
  if (!url) {
    throw new Error("DATABASE_URL/DIRECT_URL is not set. Set one in your environment before running growth:process-jobs.");
  }
  return url;
}

async function main(): Promise<void> {
  const includeDiscover = process.argv.includes("--include-discover");
  const pool = new Pool({ connectionString: requireConnectionString(), max: 1 });
  const db = poolQueryable(pool);
  const workerId = `local-dev-${process.pid}-${Date.now()}`;

  try {
    console.log("qualify_lead:", await runGrowthQualifySweep(db, workerId));
    console.log("verify_email:", await runGrowthVerifySweep(db, workerId));
    console.log("build_campaign_queue:", await runGrowthQueueSweep(db, workerId));
    console.log("schedule_followup:", await runGrowthFollowUpSweep(db, workerId));
    console.log("send (claims queued touches — inert while Shadow mode holds, same as production):", await runGrowthSendSweep(db, workerId));
    console.log("poll_replies:", await runGrowthRepliesPoll(db));

    if (includeDiscover) {
      console.log("discover_leads (consumed real Hunter.io credits):", await runGrowthDiscoverSweep(db, workerId));
    } else {
      console.log("discover_leads: skipped (pass --include-discover to also run it — consumes real Hunter.io credits each time).");
    }
  } finally {
    await pool.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Growth Engine job processing failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
