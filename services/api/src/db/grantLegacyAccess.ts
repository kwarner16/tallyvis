/**
 * Founder-only operational script: grants (or revokes) legacy/grandfathered
 * product access for one business, outside migration 0028's one-time
 * backfill (every business that existed when that migration ran was
 * already grandfathered automatically — see that migration file's own
 * header comment). TallyVis V2 Phase 3 (2026-12) — see
 * `services/entitlements.ts`'s module comment for how this state is
 * resolved, and `repositories/businesses.ts`'s `setLegacyAccessGrandfathered`
 * for the write itself. Deliberately the same shape as `grantAdmin.ts`/
 * `waiveInstallation.ts`: a one-off script a founder runs directly against
 * the database, never a dashboard feature, never reachable from any
 * customer-facing request path.
 *
 * Usage:
 *   pnpm --filter @tallyvis/api grant-legacy-access <email> <reason>
 *   pnpm --filter @tallyvis/api grant-legacy-access <email> --revoke
 */
import { getUserByEmail } from "../repositories/users";
import { setLegacyAccessGrandfathered } from "../repositories/businesses";
import { getDb } from "./pg/client";

async function main() {
  const email = process.argv[2];
  const revoke = process.argv.includes("--revoke");
  const reason = revoke ? undefined : process.argv.slice(3).join(" ").trim();

  if (!email || (!revoke && !reason)) {
    console.error(
      "Usage: pnpm --filter @tallyvis/api grant-legacy-access <email> <reason>\n" +
        "       pnpm --filter @tallyvis/api grant-legacy-access <email> --revoke",
    );
    process.exit(1);
    return;
  }

  const db = getDb();
  const user = await getUserByEmail(db, email.trim().toLowerCase());
  if (!user) {
    console.error(`No account found for ${email}.`);
    process.exit(1);
    return;
  }

  const business = await setLegacyAccessGrandfathered(db, user.businessId, !revoke, reason);
  console.log(
    `${revoke ? "Revoked" : "Granted"} legacy/grandfathered access for ${email} (business ${business.id}${
      revoke ? "" : `, reason: "${reason}"`
    }).`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
