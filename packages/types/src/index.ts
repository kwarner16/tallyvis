// Shared type contracts for Tallyvis.
//
// These types are the boundary between services/ai (which produces job
// characteristics) and packages/pricing (which consumes them). Neither side
// should depend on the other directly — both depend on this package instead.

export type ConfidenceLevel = "high" | "medium" | "low";

/**
 * A fixed, reviewed set of test-condition tags for the internal estimator
 * benchmark harness (`/dashboard/testing`, final validation & launch-
 * readiness phase, 2026-09). Lives here — not in `services/api`, where the
 * rest of that harness's types live — specifically so a client component
 * can import it directly: this package is the one thing in the repo
 * guaranteed to depend on nothing (see this file's own top comment and
 * CLAUDE.md's repository-structure notes), so it's safe to pull into a
 * browser bundle. `services/api`'s benchmark-harness code imports the
 * `BenchmarkCondition` type from here rather than redefining it.
 */
export const BENCHMARK_CONDITIONS = [
  "clear_daylight",
  "overcast",
  "bright_sun",
  "glare_reflection",
  "dusk",
  "low_light",
  "distant_photo",
  "close_up_photo",
  "mixed_distances",
  "trees_bushes",
  "partial_obstruction",
  "blurry_image",
  "poor_quality_image",
  "multi_story",
  "townhouse",
  "neighboring_property_visible",
  "missing_property_side",
  "unusual_grouped_bay_windows",
  "glass_doors",
  "screens",
  "other",
] as const;
export type BenchmarkCondition = (typeof BENCHMARK_CONDITIONS)[number];

export type AccessibilityLevel = "easy" | "moderate" | "difficult";

export type ConditionLevel = "good" | "fair" | "poor";

export type WindowType =
  "single-hung" | "double-hung" | "casement" | "sliding" | "picture" | "bay" | "other";

/**
 * Structured job characteristics for the window-cleaning vertical.
 * This is the initial beachhead vertical; other verticals (pressure washing,
 * gutter cleaning, etc.) will get their own characteristics shape under
 * packages/config and a corresponding union member here.
 */
export interface WindowCleaningCharacteristics {
  vertical: "window-cleaning";
  windowCount: number;
  windowType: WindowType;
  paneCount: number;
  stories: number;
  screens: number;
  tracks: number;
  accessibility: AccessibilityLevel;
  condition: ConditionLevel;
  hardWaterStaining: boolean;
  estimatedLaborHours: number;
  /** Whether interior (inside-the-home) window cleaning is part of this job. */
  interiorCleaning: boolean;
}

/** Union of all vertical-specific job characteristics. Extend as new verticals are added. */
export type JobCharacteristics = WindowCleaningCharacteristics;

export interface AnalysisMetadata {
  confidence: ConfidenceLevel;
  /** Human-readable notes explaining the confidence score or flagging ambiguity. */
  notes?: string[];
}

/** The full result of analyzing a property's photos. */
export interface PropertyAnalysisResult {
  characteristics: JobCharacteristics;
  metadata: AnalysisMetadata;
}

export interface PropertyImage {
  url: string;
}

export interface PropertyMetadata {
  address?: string;
  vertical: JobCharacteristics["vertical"];
  /**
   * Customer-declared hints (e.g. self-reported story count) that an
   * analyzer MAY use as a heuristic input. A real computer-vision
   * implementation should verify these independently from photos rather
   * than trust them outright — they exist here for analyzers (like a mock)
   * that have no other way to estimate them.
   */
  customerDeclaredStories?: number;
}

export interface WindowCleaningPricingRules {
  vertical: "window-cleaning";
  basePrice: number;
  pricePerWindow: number;
  pricePerPane: number;
  secondStorySurcharge: number;
  screenCleaningPrice: number;
  trackCleaningPrice: number;
  hardWaterTreatmentPrice: number;
  interiorCleaningPrice: number;
  minimumJobPrice: number;
  travelFee: number;
  difficultyMultipliers: Record<AccessibilityLevel, number>;
}

/** Union of all vertical-specific pricing rule sets. Extend as new verticals are added. */
export type PricingRules = WindowCleaningPricingRules;

/**
 * A single, versioned, business-owned pricing configuration. This is the
 * envelope around `PricingRules` that makes pricing business-specific and
 * versioned rather than a single global rate card — see
 * docs/decisions/0009-pricing-configuration-versioning.md.
 *
 * `calculateEstimate()` in packages/pricing is the only function that should
 * ever consume one of these; nothing else should read `.rules` directly and
 * re-derive a price.
 */
export interface PricingConfiguration {
  id: string;
  businessId: string;
  industry: PricingRules["vertical"];
  currency: string;
  /** Monotonically increasing per business, starting at 1. Never mutated in place. */
  version: number;
  /** ISO timestamp this version became the active configuration. */
  effectiveAt: string;
  rules: PricingRules;
}

/** The result of validating a `PricingRules` or `PricingConfiguration` before it can be saved or used. */
export interface PricingValidationResult {
  valid: boolean;
  /** Human-readable, field-specific problems. Empty when `valid` is true. */
  errors: string[];
}

export interface EstimateLineItem {
  label: string;
  amount: number;
}

export interface Estimate {
  lineItems: EstimateLineItem[];
  subtotal: number;
  total: number;
  currency: string;
  /** Carried through from the analysis so the UI can render confidence-aware messaging. */
  confidence: ConfidenceLevel;
}

/**
 * ============================== Quote domain ==============================
 * Added in Phase 5 to connect the customer estimator (apps/app's /estimate/*)
 * to the business dashboard (apps/app's /dashboard/*) — see
 * docs/decisions/0008-quote-domain-model.md. These are pure type contracts;
 * the real, persisted implementation lives in services/api (SQLite-backed
 * since Phase 9 — see docs/decisions/0011-persistence-auth-and-multi-tenancy.md),
 * not in apps/app, which only ever reaches it through services/api's
 * session-scoped service layer.
 * ============================================================================
 */

/**
 * A real, persisted Tallyvis tenant (added in Phase 9 — see
 * docs/decisions/0011-persistence-auth-and-multi-tenancy.md). Every
 * business-owned record (`Customer`, `Quote`, `PricingConfiguration`)
 * carries this id as its `businessId`, and every data-access function in
 * `services/api` scopes its query by it. Supersedes `packages/config`'s
 * `DemoBusiness`, which remains only as seed data for local development,
 * never as a production data source.
 */
export interface Business {
  id: string;
  name: string;
  email: string;
  phone: string;
  serviceArea: string;
  defaultIndustry: "window-cleaning";
  createdAt: string;
  /**
   * Phase 14 (see docs/decisions/0016-onboarding-billing-embed.md) — the
   * opaque, public identifier a website embed resolves this business by.
   * Deliberately never `id` itself: `id` is an internal handle that
   * appears in authenticated URLs and database foreign keys, while this
   * is the one identifier meant to sit in a public `<script>` tag on a
   * customer's own website. Always present for any business row created
   * since Phase 14; earlier rows were backfilled by the same migration.
   */
  publicEmbedId: string;
  /** Optional branding — used by the public estimator/quote pages where straightforward. Neither implies a full theme editor. */
  logoUrl?: string;
  brandColor?: string;
  /** Set whenever the embed route actually loads for this business — the dashboard's best-effort "is this installed" signal, never a guarantee. */
  embedLastSeenAt?: string;
  /**
   * True only for a brand-new Google signup that hasn't yet confirmed a
   * real business name (a Google signup starts with a placeholder — see
   * services/googleAuth.ts's `deriveBusinessName`) — never true for a
   * password signup, which always collects a real name upfront. The
   * dashboard requires a one-time onboarding step while this is true and
   * clears it once completed; a returning Google user never sees it
   * again. See docs/decisions and the 2026-09 onboarding-gap fix.
   */
  needsOnboarding: boolean;
  /**
   * Phase 15 (see docs/decisions/0028-mobile-sms-embed-and-growth-updates.md)
   * — whether this business wants an SMS alert sent to `notificationPhone`
   * whenever a real customer submits a new quote through the public
   * estimator. Defaults to false for every business — an explicit opt-in,
   * never inferred from having a phone number on file.
   */
  smsNotificationsEnabled: boolean;
  /**
   * The BUSINESS's own phone number to alert, in normalized E.164 form
   * (see `services/api/src/services/business.ts`'s `normalizePhoneNumber`).
   * Deliberately distinct from `phone` (the business's public-facing
   * contact number shown to customers) and from any customer's own phone
   * number — never populated from either of those automatically.
   */
  notificationPhone?: string;
  /**
   * Set exactly once, at the real causal moment this business's core
   * value was first realized: a real quote successfully created through
   * the real, embed-resolved public estimator (see
   * `services/api/src/services/activation.ts`'s
   * `recordActivationFromPublicEstimatorSubmission`, called from
   * `createQuotePublic` — the only writer of this field). Deliberately
   * NOT a quote from the dashboard's own manual "New quote" flow, and NOT
   * gated on choosing a plan, customizing pricing past the default, or
   * branding the estimator — see
   * docs/decisions/0047-self-serve-activation-foundation.md's "Causal
   * activation" addendum for why an earlier version of this field (merely
   * "the embed loaded once AND some quote exists") was too weak: those
   * two facts could be entirely unrelated to each other. Never cleared
   * once set, even if later state changes — a "time to first activation"
   * signal, not a live "currently meets the bar" flag. `undefined` means
   * not yet activated.
   */
  activatedAt?: string;
  /**
   * TallyVis V2 Phase 3 (subscription architecture, 2026-12) — the
   * explicit, auditable override that closes the "no subscription row =
   * unrestricted access" loophole (see
   * services/api/src/services/entitlements.ts) WITHOUT silently revoking
   * access from a business that shows a real sign of past legitimate
   * use. Migration 0028 (revised in Phase 4 before it was ever applied
   * to production — see that migration's own header comment)
   * backfills this `true` only for a pre-existing business with no
   * subscription row that was also activated or has at least one real
   * quote; a business with neither signal is left `false` and should be
   * reviewed via `reconcile-legacy-access`'s read-only report. Every
   * business created from that migration onward defaults to `false`
   * and must earn access through a real trial or subscription. Settable
   * afterward only via the explicit `grant-legacy-access` CLI script
   * (mirrors `grantAdmin.ts`'s own "rare, deliberate, auditable" shape)
   * — never inferred, never set by any customer-facing action. As of
   * Phase 4, this is ONLY ever consulted when a business has no
   * subscription row at all — a real subscription's own status always
   * wins, so this can never override a genuine cancellation or payment
   * failure.
   */
  legacyAccessGrandfathered: boolean;
  /** Optional business website, collected during onboarding — also the input to the optional assisted-extraction feature (`services/api/src/services/websiteExtraction.ts`). TallyVis V2 Phase 4. */
  websiteUrl?: string;
  /**
   * TallyVis V2 Phase 4 (2026-12) — self-service onboarding checklist
   * state, one timestamp per stage, stamped only when the OWNER
   * explicitly confirms that stage (see `services/api/src/services/onboarding.ts`).
   * `undefined` means not yet confirmed. Onboarding is "complete" when
   * every one of the five is set.
   */
  onboardingBusinessInfoConfirmedAt?: string;
  onboardingIndustrySelectedAt?: string;
  onboardingPricingConfirmedAt?: string;
  onboardingEstimatorConfirmedAt?: string;
  onboardingPublishedAt?: string;
  /**
   * TallyVis V2 Phase 4 — installation-verification signals, deliberately
   * SEPARATE from `embedLastSeenAt` above (which the dashboard's own
   * preview/resolution calls also touch, so it was never a trustworthy
   * "this is genuinely live on a real external website" signal).
   * `embedFirstExternalLoadAt` is stamped only when `/embed/[embedId]`
   * detects it's actually running inside an iframe — something the
   * dashboard's own "Preview" action (a new tab, never an iframe) can
   * never trigger. `testEstimateCompletedAt` is stamped when the
   * business's own "Run a test estimate" action completes a real
   * analysis-and-pricing round trip without ever creating a real
   * customer/quote row.
   */
  embedFirstExternalLoadAt?: string;
  testEstimateCompletedAt?: string;
}

export type PropertyType = "single-family" | "townhouse" | "other";

/** A customer's yes/no/unsure answer where "I don't know" is a meaningfully different answer than "no." */
export type TriState = "yes" | "no" | "unsure";

/**
 * What the customer asked to have done — distinct from what the AI observes
 * present on the property (packages/types' JobCharacteristics). A property
 * can have screens the AI detects while the customer never asked to have
 * them cleaned; pricing should reflect the latter, not just the former.
 */
export interface ServicePreferences {
  interiorCleaning: boolean;
  screens: boolean;
  tracks: boolean;
  hardWaterTreatment: TriState;
}

/**
 * What's collected before a `Customer` record exists — no `id` yet, since
 * the caller doesn't get to decide it (see `Customer`). Used wherever a UI
 * gathers a customer's details as part of creating something else (a
 * quote), not managing the customer record directly.
 *
 * `smsConsent` (Twilio A2P 10DLC compliance — see
 * docs/decisions/0029-sms-consent-and-a2p-10dlc.md) is the one piece of
 * consent a caller may legitimately supply: whether the person entering
 * these details just checked the SMS opt-in box themselves, right now.
 * Everything else about consent (when it was recorded, by what mechanism,
 * under which disclosure) is determined server-side — see `Customer`'s own
 * fields below — never trusted from client input beyond this one boolean.
 * Only the public estimator's own contact step may meaningfully set this;
 * an authenticated business creating/editing a customer on someone else's
 * behalf can never grant consent for them (see
 * `services/api/src/services/customers.ts`'s `findOrCreateCustomer`/
 * `updateCustomer`, which never forward it).
 */
export interface CustomerInput {
  name: string;
  email: string;
  phone?: string;
  smsConsent?: boolean;
}

/**
 * A business-owned customer record (added in Phase 9 — see
 * docs/decisions/0011-persistence-auth-and-multi-tenancy.md). Normalized
 * into its own table rather than only ever embedded on a `Quote`, so one
 * customer can have more than one quote and a business can be queried for
 * "this customer's quotes." `businessId` is the multi-tenant boundary:
 * never trust one supplied by a client, only the one derived from the
 * authenticated session.
 */
export interface Customer extends CustomerInput {
  id: string;
  businessId: string;
  /** A default service/job address for this customer — distinct from a specific quote's `Property.address`, which may differ per job. */
  address?: string;
  createdAt: string;
  updatedAt: string;
  /**
   * Whether this customer is CURRENTLY eligible to receive service-related
   * SMS — true after a genuine web opt-in, flipped back to `false` by a
   * recognized Twilio STOP reply (see `smsOptedOutAt`), and flipped back to
   * `true` by a recognized START/re-opt-in reply (see `smsReoptedInAt`).
   * The mere presence of `phone` above is never sufficient on its own; any
   * code that would text a customer must check this flag (see
   * `services/api/src/services/customers.ts`'s `isCustomerSmsEligible`).
   */
  smsConsent: boolean;
  /**
   * Server-recorded timestamp of the ORIGINAL web opt-in — never
   * client-supplied, and absent only when this customer never opted in at
   * all. Unlike `smsConsent` itself, this is historical evidence and is
   * deliberately NEVER cleared or overwritten by a later STOP/START cycle
   * (see `smsOptedOutAt`/`smsReoptedInAt` below for the lifecycle since),
   * so "was consent ever validly given, and when" remains answerable for
   * audit purposes even after an opt-out.
   */
  smsConsentAt?: string;
  /** How the ORIGINAL consent was captured, e.g. `"public_estimator"` — see `SMS_CONSENT_SOURCE_PUBLIC_ESTIMATOR`. Preserved across STOP/START the same way `smsConsentAt` is; absent only when this customer never opted in. */
  smsConsentSource?: string;
  /** Which version of `SMS_CONSENT_DISCLOSURE_TEXT` was shown at the moment the ORIGINAL consent was recorded — see that constant's own comment for why this is tracked. Preserved across STOP/START; absent only when this customer never opted in. */
  smsConsentDisclosureVersion?: string;
  /**
   * Server-recorded timestamp of the most recent recognized Twilio STOP
   * reply from this customer's phone (see
   * `services/api/src/services/smsWebhooks.ts`) — `undefined` if this
   * customer has never opted out. Set alongside `smsConsent` flipping to
   * `false`; never cleared by a later re-opt-in, so "was this customer ever
   * opted out, and when" stays answerable even after `START`.
   */
  smsOptedOutAt?: string;
  /**
   * Server-recorded timestamp of the most recent recognized Twilio
   * START/re-opt-in reply — `undefined` if this customer has never
   * re-opted in after an opt-out. Set alongside `smsConsent` flipping back
   * to `true`. A bare START from a phone number that was never previously
   * opted in does NOT set this (see `smsWebhooks.ts`'s own comment) — it
   * never manufactures consent that was never actually given.
   */
  smsReoptedInAt?: string;
}

/**
 * Twilio A2P 10DLC compliance (see
 * docs/decisions/0029-sms-consent-and-a2p-10dlc.md) — the single source of
 * truth for the SMS opt-in disclosure, shared by the public estimator's
 * consent checkbox (`apps/app/src/app/estimate/review/page.tsx`) and by
 * `services/api`'s consent recording (`Customer.smsConsentDisclosureVersion`
 * stamps whichever version was live at the moment a customer checked the
 * box). Bump `SMS_CONSENT_DISCLOSURE_VERSION` whenever the wording below
 * changes materially, so an already-recorded consent's stored version
 * always reflects the exact text that customer actually saw — never
 * silently reinterpreted against newer wording after the fact.
 */
export const SMS_CONSENT_DISCLOSURE_VERSION = "2026-10-01.v2";

/**
 * V1 scope only (see docs/decisions/0031-customer-sms-v1-messaging-program.md):
 * opt-in confirmation, approved-estimate notification, and post-service
 * thank-you. Deliberately does NOT mention appointment confirmations/
 * reminders or estimated-arrival notifications — those sender functions
 * exist in `customerSms.ts` for future use but are not wired to any
 * trigger today, and the live disclosure a customer agrees to must only
 * describe what TallyVis actually sends right now. Bump
 * `SMS_CONSENT_DISCLOSURE_VERSION` whenever this text changes materially.
 */
export const SMS_CONSENT_DISCLOSURE_TEXT =
  "By checking this box, I agree to receive service-related SMS messages from TallyVis about my requested service, including SMS opt-in confirmation, approved estimate updates, and post-service follow-ups. Message frequency varies based on quote and service activity. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of purchase.";

/** Recorded on `Customer.smsConsentSource` — the only legitimate consent-granting surface today. See `CustomerInput.smsConsent`'s own comment for why an authenticated business can never set this on a customer's behalf. */
export const SMS_CONSENT_SOURCE_PUBLIC_ESTIMATOR = "public_estimator";

export interface Property {
  propertyType: PropertyType;
  stories: number;
  /**
   * The service/job address — where the work will actually be performed.
   * Required as of the required-service-address change: every quote must
   * carry the location the business needs to show up to. Snapshotted onto
   * the quote at creation time and never mutated afterward, so a later
   * change to `Customer.address` (a separate, optional default/contact
   * address) never rewrites a historical quote's service location — see
   * `Customer.address`'s own comment.
   */
  address: string;
}

export interface QuotePhoto {
  id: string;
  /**
   * An opaque key identifying this photo in private object storage —
   * NEVER a directly-fetchable URL (there used to be a browser-only
   * `blob:` object URL here, which was never valid outside the tab that
   * created it and is why no customer photo ever actually reached a
   * business's dashboard before this field existed — see
   * docs/decisions/0038-quote-photo-storage.md). Render a photo by calling
   * the business-authorized quote-photo route with this quote's id and
   * this photo's `id`, never by using `storageKey` as an `<img src>`
   * directly — it is meaningless to a browser and must stay server-side.
   */
  storageKey: string;
}

export type QuoteStatus =
  "new" | "needs_review" | "more_information" | "approved" | "sent" | "accepted" | "declined";

/**
 * Centralizes which status changes are sensible so no UI has to guess.
 * "declined" is reachable from every active state (a business can decline
 * at any point); terminal states ("accepted", "declined") have no forward
 * transitions.
 */
export const QUOTE_STATUS_TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  new: ["needs_review", "approved", "declined"],
  needs_review: ["approved", "more_information", "declined"],
  more_information: ["needs_review", "declined"],
  approved: ["sent", "declined"],
  sent: ["accepted", "declined"],
  accepted: [],
  declined: [],
};

export function canTransitionQuoteStatus(from: QuoteStatus, to: QuoteStatus): boolean {
  return QUOTE_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * A single request-for-estimate flowing through the system. `customerId`
 * is the real foreign key a repository must use for multi-tenant scoping
 * and ownership checks; `customer` is that same customer's current record,
 * hydrated alongside it for convenience so every existing consumer that
 * reads `quote.customer.name` keeps working unchanged (see
 * docs/decisions/0011-persistence-auth-and-multi-tenancy.md). `property` is
 * still embedded rather than normalized — it's job-specific, not a record
 * with an identity or lifecycle of its own the way a customer has.
 */
export interface Quote {
  id: string;
  businessId: string;
  customerId: string;
  customer: Customer;
  property: Property;
  servicePreferences: ServicePreferences;
  notes: string;
  photos: QuotePhoto[];
  analysis: PropertyAnalysisResult;
  estimate: Estimate;
  /**
   * The exact pricing configuration version used to price this quote,
   * pinned at creation time. Re-pricing an existing quote (e.g. after
   * editing its analyzed characteristics) must look up this specific
   * version rather than whatever configuration is currently active, so a
   * business changing its prices does not retroactively change quotes that
   * already exist.
   */
  pricingConfigId: string;
  status: QuoteStatus;
  createdAt: string;
  updatedAt: string;
  /**
   * Customer interaction/response tracking (added in Phase 10 alongside
   * secure quote sharing — see
   * docs/decisions/0012-secure-quote-sharing.md). All optional and set only
   * as the corresponding event actually happens: `undefined` means it
   * hasn't happened yet, not that it's unknown. `acceptedAt`/`declinedAt`
   * are set once, the first time `status` becomes that value, and never
   * change again — both are terminal in `QUOTE_STATUS_TRANSITIONS`.
   */
  firstViewedAt?: string;
  lastViewedAt?: string;
  acceptedAt?: string;
  declinedAt?: string;
  /** The most recent "request changes" submission's timestamp and note — a single slot, not a history. See the ADR for why one note fits this phase. */
  changesRequestedAt?: string;
  customerRequestNote?: string;
  /**
   * The most recent "send quote by email" attempt (Phase 14 — see
   * docs/decisions/0016-onboarding-billing-embed.md) — a single slot, the
   * same "most recent, not a history" shape `changesRequestedAt` already
   * uses. `emailSentAt` is when the attempt was made, not a guarantee of
   * inbox delivery; `emailDeliveryStatus` reflects only what the
   * configured provider reported at send time.
   */
  emailSentAt?: string;
  emailDeliveryStatus?: "sent" | "failed";
  emailProviderMessageId?: string;
}

/**
 * ====================== Pressure washing (proposed) =======================
 * Second-vertical architecture spike (TallyVis V2, isolated worktree),
 * revised per owner decision on the initial architecture proposal (see
 * `docs/decisions/proposed-pressure-washing-industry-architecture.md` and
 * its companion pricing specification doc). These types exist and are
 * unit-tested (`packages/pricing`'s `calculatePressureWashingEstimate`) but
 * are DELIBERATELY NOT YET part of the `JobCharacteristics`/`PricingRules`
 * unions above, and nothing in `services/ai`, `services/api`, or either app
 * references them — that integration is explicitly deferred until Phase 5A
 * lands (owner directive). Adding a variant to those unions makes every
 * exhaustive `switch` over `.vertical` in `packages/pricing` (and
 * eventually `services/ai`) a compile error until a matching case is added
 * there too — real estimator/dashboard/AI-prompt work spanning several
 * files, not a types change.
 * ============================================================================
 */

/**
 * Approved initial category list (owner decision). Deferred: roof cleaning,
 * gutter cleaning, commercial buildings, specialized restoration. "Sidewalk"
 * covers walkways generally — not split into a separate category.
 */
export type PressureWashingServiceType =
  "driveway" | "sidewalk" | "patio" | "pool-deck" | "house-exterior" | "fence";

/**
 * Standard pressure washing uses a concentrated high-pressure stream; soft
 * washing uses low pressure plus a cleaning solution and is the
 * industry-standard method for surfaces pressure can damage (siding, stucco,
 * fencing, roofing-adjacent trim) or that benefit from killing algae/mold at
 * the root rather than just blasting visible growth off. Modeled per
 * service area (not a single job-wide flag) because one estimate commonly
 * mixes a pressure-washed driveway with a soft-washed house exterior.
 *
 * Owner decision: customers are never asked to choose between "pressure"
 * and "soft" directly — most homeowners don't know or care about the
 * distinction, only that their siding shouldn't get damaged. A business
 * configures its own default method per service type
 * (`PressureWashingServiceRate.defaultWashMethod`) and the estimator applies
 * it automatically; `PressureWashingServiceArea.washMethod` is still an
 * explicit, required field on the confirmed pricing input (so pricing math
 * never has to look elsewhere for it), but a future estimator UI populates
 * it FROM the business's configured default rather than prompting the
 * customer — see the pricing specification doc.
 */
export type WashMethod = "pressure" | "soft";

export type PressureWashingSurfaceMaterial =
  | "concrete"
  | "pavers"
  | "natural-stone"
  | "brick"
  | "asphalt"
  | "wood-decking"
  | "composite-decking"
  | "vinyl-siding"
  | "fiber-cement-siding"
  | "stucco"
  | "brick-siding"
  | "chain-link"
  | "metal"
  | "other";

/**
 * A business-defined flat price for a coarse size tier of a given service
 * type (e.g. "Small driveway (1-2 cars)" → $120), used by the
 * `"size-category"` branch of `PressureWashingSizingInput` below — see that
 * type's own comment for why this exists as a distinct, named mechanism
 * rather than being folded into "flat rate." `id` is business-assigned and
 * stable (referenced by `PressureWashingSizingInput`), `label` is the
 * customer-facing description, `price` is the flat charge for this category
 * before material/condition/accessibility adjustments.
 */
export interface PressureWashingSizeCategory {
  id: string;
  label: string;
  price: number;
}

/**
 * How a service area's size was priced — owner decision: a confirmed
 * physical measurement and a confirmed size category are DISTINCT pricing
 * inputs, not two ways of producing the same number. This is a
 * discriminated union specifically so the two can never be confused with
 * each other or with an unconfirmed AI estimate (see each variant's own
 * comment and the architecture proposal's measurement-safeguards section).
 *
 * There is no variant for "AI-suggested, unconfirmed" — that state can only
 * ever exist in the AI service's own raw-observation type (future work, not
 * in this package), never here. A `"size-category"` chosen because the
 * customer confirmed/corrected an AI suggestion is still, by the time it
 * reaches this type, a customer-confirmed category selection —
 * `categorySource` records that provenance for audit/UX purposes, but the
 * value itself carries exactly the same pricing weight as one the customer
 * picked with no AI involved at all. Per owner decision: AI size
 * suggestions are always coarse categories, never an exact measurement — so
 * there is no corresponding "ai-suggested" provenance on the `"measured"`
 * variant, only `"customer-entered"`.
 */
export type PressureWashingSizingInput =
  | {
      method: "measured";
      squareFootage: number;
      measurementSource: "customer-entered";
    }
  | {
      method: "size-category";
      /** Must match a `PressureWashingSizeCategory.id` configured on this service type's rate. */
      sizeCategoryId: string;
      categorySource: "customer-selected" | "customer-confirmed-ai-suggestion";
    };

/**
 * One service area within a single multi-service estimate (e.g. "driveway"
 * and "house exterior" priced together in one job) — see
 * `PressureWashingCharacteristics.serviceAreas`. `id` is a stable
 * caller-assigned key (not a database id) so a UI can map edits and line
 * items back to the right area across re-renders/re-pricing.
 *
 * Every field on this type is, by construction, a CONFIRMED pricing input —
 * exactly like `WindowCleaningCharacteristics` today, this is the far side
 * of the human-review step, never raw/unconfirmed AI output. See `sizing`'s
 * own comment for the one field that needed a richer shape than a plain
 * scalar to preserve that guarantee across two genuinely different sizing
 * workflows.
 */
export interface PressureWashingServiceArea {
  id: string;
  serviceType: PressureWashingServiceType;
  surfaceMaterial: PressureWashingSurfaceMaterial;
  washMethod: WashMethod;
  /** Visible staining/algae/mold/grime severity — reuses the same three-tier scale as window cleaning's `condition` rather than inventing a parallel one. */
  condition: ConditionLevel;
  accessibility: AccessibilityLevel;
  sizing: PressureWashingSizingInput;
  /** Add-on ids selected for this area — must each match an *enabled*, applicable `PressureWashingAddOn.id` in the pricing configuration used to price this job. Duplicate ids are tolerated (deduped, never double-charged) rather than rejected — see `calculatePressureWashingEstimate`. */
  selectedAddOnIds: string[];
}

export interface PressureWashingCharacteristics {
  vertical: "pressure-washing";
  serviceAreas: PressureWashingServiceArea[];
  /** Relevant mainly to `house-exterior` accessibility (ladder work) — a single property-level fact, not per service area. */
  stories: number;
  estimatedLaborHours: number;
}

/**
 * A business-configurable add-on (owner decision: generic catalog, not a
 * fixed enumerated list of add-on types the way window cleaning's
 * screens/tracks/hard-water are fixed fields). `enabled` lets a business
 * temporarily retire an add-on without losing its configuration or
 * breaking a historical quote that already referenced it.
 * `applicableServiceTypes` is required and non-empty — an add-on must
 * explicitly declare which service types it can be attached to rather than
 * implicitly applying everywhere, so "rust removal" can't accidentally be
 * selectable on a patio with no rust-prone metal surfaces.
 */
export interface PressureWashingAddOn {
  id: string;
  label: string;
  price: number;
  enabled: boolean;
  applicableServiceTypes: PressureWashingServiceType[];
}

/**
 * A non-binding list of commonly-offered add-ons a business can optionally
 * import as a starting point when setting up its catalog — NEVER a default
 * pricing rule, never auto-applied, and deliberately carrying no price (see
 * owner decision: "do not hardcode default example prices as mandatory
 * pricing rules"). A future onboarding UI may offer these as one-click
 * templates the business then prices and enables itself.
 */
export const PRESSURE_WASHING_STARTER_ADD_ON_SUGGESTIONS: readonly {
  label: string;
  description: string;
}[] = [
  { label: "Oil stain treatment", description: "Targeted pre-treatment for driveway/garage oil stains before washing." },
  { label: "Rust removal", description: "Chemical treatment for rust staining from sprinklers, furniture, or metal fixtures." },
  { label: "Algae treatment", description: "Treatment for green/black algae growth, commonly on siding, decks, or pool decks." },
  { label: "Pre-treatment", description: "A chemical soak applied before washing to loosen heavy buildup." },
  { label: "Post-treatment", description: "A protective or sealing treatment applied after washing." },
  { label: "Furniture relocation", description: "Moving patio furniture, planters, or other items to access the surface being cleaned." },
];

/**
 * A business's configured rate for one service type. At least one of
 * `pricePerSquareFoot` or a non-empty `sizeCategories` must be configured
 * (see `validatePressureWashingRules`) — a service type offered only via
 * size categories simply omits `pricePerSquareFoot`, and a business that
 * wants one flat price regardless of size defines exactly one category
 * (e.g. "Standard") rather than this type having a third, separate
 * "flat rate" mechanism — see the pricing specification doc for why that
 * collapse is deliberate (owner guidance to avoid duplicating mechanisms
 * that already do the same job).
 */
export interface PressureWashingServiceRate {
  serviceType: PressureWashingServiceType;
  /** Used when a service area's confirmed `sizing.method` is `"measured"`. Omitted entirely when this service type is only offered via size categories. */
  pricePerSquareFoot?: number;
  /** Used when a service area's confirmed `sizing.method` is `"size-category"`. Empty when this service type is only offered via measured pricing. */
  sizeCategories: PressureWashingSizeCategory[];
  /** Floor for this service type alone, applied before the job-wide `minimumJobPrice` floor below. */
  minimumCharge: number;
  /** The method this business uses for this service type by default — see `WashMethod`'s own comment on why the customer is never asked directly. */
  defaultWashMethod: WashMethod;
  /** Added when an area of this service type uses `washMethod: "soft"`. */
  softWashSurcharge: number;
}

export interface PressureWashingPricingRules {
  vertical: "pressure-washing";
  /** One rate per supported `PressureWashingServiceType` — see `validatePressureWashingRules` for the completeness check. */
  serviceRates: PressureWashingServiceRate[];
  surfaceMaterialMultipliers: Record<PressureWashingSurfaceMaterial, number>;
  conditionMultipliers: Record<ConditionLevel, number>;
  difficultyMultipliers: Record<AccessibilityLevel, number>;
  addOns: PressureWashingAddOn[];
  /** Floor across the whole job (all service areas combined), applied after travel. */
  minimumJobPrice: number;
  travelFee: number;
}
