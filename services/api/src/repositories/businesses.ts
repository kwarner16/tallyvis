import { randomBytes } from "node:crypto";
import type { Business } from "@tallyvis/types";
import { makeId } from "../db/ids";
import type { Queryable } from "../db/pg/client";

interface BusinessRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  service_area: string;
  default_industry: string;
  created_at: string;
  public_embed_id: string;
  logo_url: string | null;
  brand_color: string | null;
  embed_last_seen_at: string | null;
  needs_onboarding: boolean;
  sms_notifications_enabled: boolean;
  notification_phone: string | null;
  activated_at: string | null;
  legacy_access_grandfathered: boolean;
  website_url: string | null;
  onboarding_business_info_confirmed_at: string | null;
  onboarding_industry_selected_at: string | null;
  onboarding_pricing_confirmed_at: string | null;
  onboarding_estimator_confirmed_at: string | null;
  onboarding_published_at: string | null;
  embed_first_external_load_at: string | null;
  test_estimate_completed_at: string | null;
}

function toBusiness(row: BusinessRow): Business {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    serviceArea: row.service_area,
    defaultIndustry: "window-cleaning",
    createdAt: row.created_at,
    publicEmbedId: row.public_embed_id,
    logoUrl: row.logo_url ?? undefined,
    brandColor: row.brand_color ?? undefined,
    embedLastSeenAt: row.embed_last_seen_at ?? undefined,
    needsOnboarding: row.needs_onboarding,
    smsNotificationsEnabled: row.sms_notifications_enabled,
    notificationPhone: row.notification_phone ?? undefined,
    activatedAt: row.activated_at ?? undefined,
    legacyAccessGrandfathered: row.legacy_access_grandfathered,
    websiteUrl: row.website_url ?? undefined,
    onboardingBusinessInfoConfirmedAt: row.onboarding_business_info_confirmed_at ?? undefined,
    onboardingIndustrySelectedAt: row.onboarding_industry_selected_at ?? undefined,
    onboardingPricingConfirmedAt: row.onboarding_pricing_confirmed_at ?? undefined,
    onboardingEstimatorConfirmedAt: row.onboarding_estimator_confirmed_at ?? undefined,
    onboardingPublishedAt: row.onboarding_published_at ?? undefined,
    embedFirstExternalLoadAt: row.embed_first_external_load_at ?? undefined,
    testEstimateCompletedAt: row.test_estimate_completed_at ?? undefined,
  };
}

/** Same shape/entropy as `auth/session.ts`'s session tokens — opaque and unguessable, since this is the one identifier meant to appear in a public `<script>` tag. Hex, not base64url: it has to survive unescaped inside an HTML attribute and a URL path segment without encoding surprises. */
function generatePublicEmbedId(): string {
  return randomBytes(12).toString("hex");
}

export interface CreateBusinessInput {
  name: string;
  email: string;
  phone?: string;
  serviceArea?: string;
  /** See `Business.needsOnboarding`'s own comment — only ever true for a brand-new Google signup. */
  needsOnboarding?: boolean;
}

/** No ownership scoping here — creating a business is how a tenant boundary comes into existence in the first place. */
export async function createBusiness(db: Queryable, input: CreateBusinessInput): Promise<Business> {
  const id = makeId("business");
  const createdAt = new Date().toISOString();
  const publicEmbedId = generatePublicEmbedId();
  const needsOnboarding = input.needsOnboarding ?? false;
  await db.query(
    `INSERT INTO businesses (id, name, email, phone, service_area, default_industry, created_at, public_embed_id, needs_onboarding)
     VALUES ($1, $2, $3, $4, $5, 'window-cleaning', $6, $7, $8)`,
    [id, input.name, input.email, input.phone ?? "", input.serviceArea ?? "", createdAt, publicEmbedId, needsOnboarding],
  );

  return {
    id,
    name: input.name,
    email: input.email,
    phone: input.phone ?? "",
    serviceArea: input.serviceArea ?? "",
    defaultIndustry: "window-cleaning",
    createdAt,
    publicEmbedId,
    needsOnboarding,
    smsNotificationsEnabled: false,
    notificationPhone: undefined,
    // New businesses are never grandfathered — the column's own DB
    // DEFAULT FALSE already enforces this at the schema level; set here
    // too purely because this in-memory object is constructed directly
    // rather than read back from the row the INSERT above just wrote.
    legacyAccessGrandfathered: false,
  };
}

/** A business may only ever read/update its own row — callers pass the id from an already-validated session, never from client input. */
export async function getBusinessById(db: Queryable, id: string): Promise<Business | undefined> {
  const result = await db.query<BusinessRow>(`SELECT * FROM businesses WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? toBusiness(row) : undefined;
}

/**
 * Resolves a business by its PUBLIC embed identifier — the one lookup in
 * this file that's safe to drive from unauthenticated, client-supplied
 * input, precisely because `publicEmbedId` (unlike `id`) is the identifier
 * designed to be public. See docs/decisions/0016-onboarding-billing-embed.md.
 */
export async function getBusinessByPublicEmbedId(db: Queryable, publicEmbedId: string): Promise<Business | undefined> {
  const result = await db.query<BusinessRow>(`SELECT * FROM businesses WHERE public_embed_id = $1`, [publicEmbedId]);
  const row = result.rows[0];
  return row ? toBusiness(row) : undefined;
}

/** Best-effort "is the embed actually installed somewhere" signal for the dashboard — bumped every time the embed route resolves this business, never a guarantee of a live/working installation. */
export async function touchEmbedLastSeen(db: Queryable, businessId: string): Promise<void> {
  await db.query(`UPDATE businesses SET embed_last_seen_at = $1 WHERE id = $2`, [
    new Date().toISOString(),
    businessId,
  ]);
}

export interface UpdateBusinessInput {
  name: string;
  email: string;
  phone: string;
  serviceArea: string;
  logoUrl?: string;
  brandColor?: string;
  /** TallyVis V2 Phase 4 — optional, never required. `undefined` clears it (same explicit-clear semantics as `logoUrl`/`brandColor` above), since this whole function always writes every field it owns rather than partial-patching. */
  websiteUrl?: string;
}

export async function updateBusiness(db: Queryable, id: string, input: UpdateBusinessInput): Promise<Business> {
  await db.query(
    `UPDATE businesses SET name = $1, email = $2, phone = $3, service_area = $4, logo_url = $5, brand_color = $6, website_url = $7 WHERE id = $8`,
    [input.name, input.email, input.phone, input.serviceArea, input.logoUrl ?? null, input.brandColor ?? null, input.websiteUrl ?? null, id],
  );
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}

/**
 * TallyVis V2 Phase 4 — the five self-service onboarding checklist
 * stages. `COALESCE`-stamps each column (never overwrites an
 * already-set timestamp, mirroring `markBusinessActivated`'s own
 * idempotent pattern above) so re-confirming a stage already marked
 * complete is always a safe no-op rather than resetting its original
 * timestamp.
 */
export type OnboardingStage = "businessInfo" | "industry" | "pricing" | "estimator" | "published";

const ONBOARDING_STAGE_COLUMNS: Record<OnboardingStage, string> = {
  businessInfo: "onboarding_business_info_confirmed_at",
  industry: "onboarding_industry_selected_at",
  pricing: "onboarding_pricing_confirmed_at",
  estimator: "onboarding_estimator_confirmed_at",
  published: "onboarding_published_at",
};

export async function confirmOnboardingStage(db: Queryable, id: string, stage: OnboardingStage): Promise<Business> {
  const column = ONBOARDING_STAGE_COLUMNS[stage];
  await db.query(`UPDATE businesses SET ${column} = COALESCE(${column}, $1) WHERE id = $2`, [
    new Date().toISOString(),
    id,
  ]);
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}

/** Stamped the first time `/embed/[embedId]` confirms it's genuinely running inside an iframe — see migration 0029's own comment for why this, not `embedLastSeenAt`, is the real "installed on an external site" signal. Idempotent via COALESCE, same pattern as `confirmOnboardingStage` above. */
export async function markEmbedFirstExternalLoad(db: Queryable, id: string): Promise<void> {
  await db.query(`UPDATE businesses SET embed_first_external_load_at = COALESCE(embed_first_external_load_at, $1) WHERE id = $2`, [
    new Date().toISOString(),
    id,
  ]);
}

/** Stamped by `services/testEstimate.ts` once a real, non-persisted test analysis-and-pricing round trip completes. Idempotent via COALESCE — only the FIRST successful test matters for the installation checklist. */
export async function markTestEstimateCompleted(db: Queryable, id: string): Promise<void> {
  await db.query(`UPDATE businesses SET test_estimate_completed_at = COALESCE(test_estimate_completed_at, $1) WHERE id = $2`, [
    new Date().toISOString(),
    id,
  ]);
}

export interface UpdateSmsNotificationSettingsInput {
  enabled: boolean;
  /** Already-normalized E.164, or `undefined` to clear it — never raw user input (see `services/business.ts`'s `normalizePhoneNumber`, which every caller must run first). */
  notificationPhone?: string;
}

export async function updateSmsNotificationSettings(
  db: Queryable,
  id: string,
  input: UpdateSmsNotificationSettingsInput,
): Promise<Business> {
  await db.query(`UPDATE businesses SET sms_notifications_enabled = $1, notification_phone = $2 WHERE id = $3`, [
    input.enabled,
    input.notificationPhone ?? null,
    id,
  ]);
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}

/** The one-time Google-signup onboarding step's write — sets the real business name and clears `needsOnboarding` together, so a business can never end up with a confirmed name but a still-pending onboarding flag (or vice versa). */
export async function completeOnboarding(db: Queryable, id: string, name: string): Promise<Business> {
  await db.query(`UPDATE businesses SET name = $1, needs_onboarding = false WHERE id = $2`, [name, id]);
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}

/**
 * Stamps `activated_at` the first time this business is activated — the
 * `COALESCE` makes this idempotent and one-way at the SQL level, never
 * overwriting an already-set timestamp even under concurrent calls. The
 * caller (`services/activation.ts`'s
 * `recordActivationFromPublicEstimatorSubmission`, itself only ever
 * called from `createQuotePublic` after a real quote is persisted) is
 * responsible for only calling this at the real causal event; this
 * function trusts that decision rather than re-deriving it.
 */
export async function markBusinessActivated(db: Queryable, id: string): Promise<Business> {
  await db.query(`UPDATE businesses SET activated_at = COALESCE(activated_at, $1) WHERE id = $2`, [
    new Date().toISOString(),
    id,
  ]);
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}

/**
 * TallyVis V2 Phase 3 (2026-12) — the explicit, auditable way to grant (or
 * revoke) legacy/grandfathered product access for ONE business outside
 * migration 0028's one-time backfill (every business that existed when
 * that migration ran was already grandfathered automatically — see its
 * own header comment). Mirrors `db/grantAdmin.ts`'s shape exactly: a
 * founder-run script, never a dashboard feature, never reachable from any
 * customer-facing request path — see that script and
 * `db/grantLegacyAccess.ts`. `reason` is required on grant (never
 * optional) specifically so this is never a silent, unexplained override —
 * `services/entitlements.ts`'s `grandfathered` state has no other source
 * of truth to cross-check it against.
 */
export async function setLegacyAccessGrandfathered(
  db: Queryable,
  id: string,
  grandfathered: boolean,
  reason?: string,
): Promise<Business> {
  await db.query(
    `UPDATE businesses
     SET legacy_access_grandfathered = $1,
         legacy_access_grandfathered_reason = $2,
         legacy_access_grandfathered_at = $3
     WHERE id = $4`,
    [grandfathered, grandfathered ? reason ?? null : null, grandfathered ? new Date().toISOString() : null, id],
  );
  const updated = await getBusinessById(db, id);
  if (!updated) throw new Error(`Business "${id}" not found after update.`);
  return updated;
}
