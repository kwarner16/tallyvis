/**
 * The canonical, ordered list of migration filenames under `./migrations/`
 * — the single source of truth for both applying migrations
 * (`migrate.ts`, a deploy-time-only operation — see that file's own
 * comment) and verifying the deployed schema is up to date at ordinary
 * request time (`client.ts`'s `assertSchemaUpToDate`) WITHOUT ever
 * touching the filesystem from a request handler.
 *
 * This exists because Vercel's serverless bundling (`@vercel/nft`, driven
 * by static import analysis) has no way to know that `readdirSync`ing a
 * runtime-computed directory needs those `.sql` files included in the
 * deployment — they're plain data files, not imported by any `import`/
 * `require` statement, so they were silently absent from the deployed
 * function, and every request touching the database failed with `ENOENT:
 * no such file or directory, scandir '/var/task/.../migrations'`. See
 * docs/decisions/0021-postgres-migration.md's "Production migration
 * strategy" addendum for the full incident and the architecture this
 * replaced (migrations auto-running from `getDb()` on every request).
 *
 * Whenever a new migration file is added under `./migrations/`, add its
 * filename here too, in the same commit — nothing else discovers it.
 */
export const MIGRATION_FILENAMES: readonly string[] = [
  "0001_core.sql",
  "0002_quote_sharing.sql",
  "0003_job_outcomes.sql",
  "0004_accounts_billing.sql",
  "0005_google_auth.sql",
  "0006_benchmark_cases.sql",
  "0007_google_onboarding.sql",
  "0008_sms_notifications.sql",
  "0009_sms_consent.sql",
  "0010_sms_stop_start_sync.sql",
  "0011_trial_eligibility.sql",
  "0012_admin.sql",
  "0013_subscription_provider_status.sql",
  "0014_feedback.sql",
  "0015_creator_program.sql",
  "0016_creator_program_v1_1.sql",
  "0017_sales_call_tracker.sql",
  "0018_creator_outreach.sql",
  "0019_dashboard_tour.sql",
  "0020_account_deletion_fk_fix.sql",
  // 0021-0025: Creator Applications + the Hunter-based outbound Growth
  // Engine (docs/decisions/0043/0044/0045/0046) — already applied to the
  // real production database under exactly these filenames before this
  // list was reconciled with the self-serve activation/acquisition work
  // below, which is why their numbers are fixed and the two migrations
  // that follow were renumbered instead. See
  // docs/decisions/0046-growth-engine-evidence-grounded-qualification.md's
  // recovery report for the full reconciliation history.
  "0021_creator_applications.sql",
  "0022_growth_leads_campaigns.sql",
  "0023_growth_sending_and_jobs.sql",
  "0024_growth_suppression_replies_settings.sql",
  "0025_growth_provider_integration.sql",
  // 0026-0027: self-serve activation + marketing acquisition attribution
  // (docs/decisions/0047/0048) — renumbered from 0021/0022 during the
  // same reconciliation, since production had never applied anything
  // under those two filenames. See each file's own comment.
  "0026_business_activation.sql",
  "0027_acquisition_attribution.sql",
  // TallyVis V2 Phase 3 (subscription architecture, 2026-12) — see that
  // migration file's own header comment.
  "0028_subscription_entitlements_and_trial.sql",
  // TallyVis V2 Phase 4 (self-service onboarding & cost-protection
  // hardening, 2026-12) — see that migration file's own header comment.
  "0029_onboarding_and_cost_hardening.sql",
];
