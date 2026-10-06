/**
 * Autonomous Growth Engine — Phase 1 (internal lead-gen/outbound-email
 * system — see docs/decisions/0046-autonomous-growth-engine.md). Shared
 * between `services/api` (validation, eligibility checks) and `apps/app`
 * (admin UI labels), the same "policy/display constants live in
 * packages/config" shape `salesCallTracker.ts`/`creatorOutreachTracker.ts`
 * already use — never duplicated per component.
 */

// ---------------------------------------------------------------------------
// Lead type / status
// ---------------------------------------------------------------------------

export type GrowthLeadType = "sales" | "creator";
export const GROWTH_LEAD_TYPES: readonly GrowthLeadType[] = ["sales", "creator"];
export function isGrowthLeadType(value: string): value is GrowthLeadType {
  return (GROWTH_LEAD_TYPES as readonly string[]).includes(value);
}

export type GrowthLeadStatus =
  | "discovered"
  | "enriching"
  | "qualified"
  | "rejected"
  | "queued"
  | "contacted"
  | "follow_up_due"
  | "replied"
  | "interested"
  | "demo_requested"
  | "trial_started"
  | "converted"
  | "not_interested"
  | "invalid_email"
  | "bounced"
  | "unsubscribed"
  | "suppressed";

export const GROWTH_LEAD_STATUSES: readonly GrowthLeadStatus[] = [
  "discovered",
  "enriching",
  "qualified",
  "rejected",
  "queued",
  "contacted",
  "follow_up_due",
  "replied",
  "interested",
  "demo_requested",
  "trial_started",
  "converted",
  "not_interested",
  "invalid_email",
  "bounced",
  "unsubscribed",
  "suppressed",
];

export function isGrowthLeadStatus(value: string): value is GrowthLeadStatus {
  return (GROWTH_LEAD_STATUSES as readonly string[]).includes(value);
}

export const GROWTH_LEAD_STATUS_LABELS: Record<GrowthLeadStatus, string> = {
  discovered: "Discovered",
  enriching: "Enriching",
  qualified: "Qualified",
  rejected: "Rejected",
  queued: "Queued",
  contacted: "Contacted",
  follow_up_due: "Follow-up Due",
  replied: "Replied",
  interested: "Interested",
  demo_requested: "Demo Requested",
  trial_started: "Trial Started",
  converted: "Converted",
  not_interested: "Not Interested",
  invalid_email: "Invalid Email",
  bounced: "Bounced",
  unsubscribed: "Unsubscribed",
  suppressed: "Suppressed",
};

/**
 * Statuses that mean "this lead may never automatically receive another
 * outbound email" — the single source of truth `growthEligibility.ts`
 * consults. Deliberately NOT configurable per campaign (spec's own
 * "never allow campaigns to exceed global safety limits" + the adjustment
 * #2 "no bypass" requirement).
 */
export const GROWTH_LEAD_NON_CONTACTABLE_STATUSES: readonly GrowthLeadStatus[] = [
  "rejected",
  "replied",
  "interested",
  "demo_requested",
  "trial_started",
  "converted",
  "not_interested",
  "invalid_email",
  "bounced",
  "unsubscribed",
  "suppressed",
];

export function isGrowthLeadContactable(status: string): boolean {
  return !(GROWTH_LEAD_NON_CONTACTABLE_STATUSES as readonly string[]).includes(status);
}

// ---------------------------------------------------------------------------
// Qualification
// ---------------------------------------------------------------------------

export type GrowthQualificationStatus = "unscored" | "high_priority" | "qualified" | "manual_review" | "rejected";

export const GROWTH_QUALIFICATION_STATUSES: readonly GrowthQualificationStatus[] = [
  "unscored",
  "high_priority",
  "qualified",
  "manual_review",
  "rejected",
];

export function isGrowthQualificationStatus(value: string): value is GrowthQualificationStatus {
  return (GROWTH_QUALIFICATION_STATUSES as readonly string[]).includes(value);
}

export const GROWTH_QUALIFICATION_STATUS_LABELS: Record<GrowthQualificationStatus, string> = {
  unscored: "Not Yet Scored",
  high_priority: "High Priority",
  qualified: "Qualified",
  manual_review: "Needs Manual Review",
  rejected: "Rejected",
};

/**
 * Score (0-100) -> qualification status, per spec §4's suggested bands.
 * Thresholds are configurable per campaign (`qualification_threshold`
 * only raises the bar for "qualified"/"high_priority" to become
 * contactable — it never lowers these fixed band boundaries, which exist
 * to keep score labels consistent across the whole system).
 */
export const GROWTH_QUALIFICATION_BANDS = {
  highPriorityMin: 80,
  qualifiedMin: 65,
  manualReviewMin: 50,
} as const;

export function qualificationStatusForScore(score: number): GrowthQualificationStatus {
  if (score >= GROWTH_QUALIFICATION_BANDS.highPriorityMin) return "high_priority";
  if (score >= GROWTH_QUALIFICATION_BANDS.qualifiedMin) return "qualified";
  if (score >= GROWTH_QUALIFICATION_BANDS.manualReviewMin) return "manual_review";
  return "rejected";
}

/**
 * Scoring rule constants — kept separate per lead type (adjustment #9:
 * "scoring rules... must remain distinct" between creator and sales
 * funnels). Each entry is a human-readable signal description paired with
 * a point delta; `growthLeads.ts`'s scorer looks these up by key rather
 * than hard-coding point values inline, so the UI can render
 * `score_reason_json` back into readable text.
 */
export const GROWTH_SALES_SCORING_SIGNALS = {
  operatingBusiness: { points: 15, label: "Appears to be an actively operating window-cleaning business" },
  residentialService: { points: 10, label: "Offers residential service" },
  workingWebsite: { points: 15, label: "Has a working website" },
  identifiableContact: { points: 10, label: "Has an identifiable owner/contact" },
  relevantEmail: { points: 10, label: "Has a relevant business email" },
  acceptsLeads: { points: 10, label: "Evidence the business actively accepts leads" },
  onlineEstimateForm: { points: 10, label: "Has an online estimate/contact form" },
  geographicFit: { points: 10, label: "Good geographic fit" },
  /**
   * Added alongside the Phase 2 evidence-grounded research layer (see
   * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md).
   * `geographicFit` only ever withholds a bonus when evidence is absent —
   * it cannot on its own stop a wrong-country business (e.g. a French or
   * UK window cleaner matched by a US-focused Hunter Discover query) from
   * still reaching `qualified` on other signals alone. This is the one
   * new signal key this phase adds (not a parallel scoring system — same
   * object, same point mechanism, same bands) specifically so a
   * confirmed WRONG geography is an active penalty, not just a missing
   * bonus.
   */
  wrongGeography: { points: -40, label: "Evidence the business operates outside the target geography" },
  strongProductFit: { points: 10, label: "Strong product fit for automated estimating" },
  noLongerOperating: { points: -40, label: "Evidence the business is no longer operating" },
  unrelatedIndustry: { points: -50, label: "Unrelated industry" },
  genericDirectoryListing: { points: -20, label: "Generic directory listing with no evidence of a real business" },
  existingCustomer: { points: -100, label: "Already a TallyVis customer" },
  previouslyUnsubscribed: { points: -100, label: "Previously unsubscribed" },
  recentlyContacted: { points: -30, label: "Recently contacted" },
  invalidEmail: { points: -50, label: "Invalid email" },
  poorDataQuality: { points: -15, label: "Poor data quality" },
  noUsefulContact: { points: -30, label: "No useful contact information" },
} as const;

export const GROWTH_CREATOR_SCORING_SIGNALS = {
  relevantNiche: { points: 20, label: "Home-service / window-cleaning / exterior-cleaning niche" },
  entrepreneurshipNiche: { points: 10, label: "Entrepreneurship/small-business niche with audience overlap" },
  audienceOverlap: { points: 20, label: "Audience plausibly overlaps with TallyVis's target customer" },
  activePublicPresence: { points: 15, label: "Active public posting presence" },
  identifiableContact: { points: 10, label: "Has an identifiable contact email or profile" },
  reasonableReach: { points: 10, label: "Reasonable follower/reach size for outreach" },
  existingCreator: { points: -100, label: "Already a Founding Creator" },
  previouslyUnsubscribed: { points: -100, label: "Previously unsubscribed" },
  recentlyContacted: { points: -30, label: "Recently contacted" },
  invalidContact: { points: -50, label: "Invalid or unusable contact" },
  poorDataQuality: { points: -15, label: "Poor data quality" },
} as const;

// ---------------------------------------------------------------------------
// Campaigns / rollout mode
// ---------------------------------------------------------------------------

/**
 * Rollout mode (spec §31). Ordered from safest to most autonomous —
 * `rolloutModeRank` below is the only place that ordering is encoded,
 * used to enforce "a campaign can never be more autonomous than the
 * global setting" (adjustment #10).
 */
export type GrowthRolloutMode = "shadow" | "approval" | "limited_autonomous" | "normal";

export const GROWTH_ROLLOUT_MODES: readonly GrowthRolloutMode[] = ["shadow", "approval", "limited_autonomous", "normal"];

export function isGrowthRolloutMode(value: string): value is GrowthRolloutMode {
  return (GROWTH_ROLLOUT_MODES as readonly string[]).includes(value);
}

export const GROWTH_ROLLOUT_MODE_LABELS: Record<GrowthRolloutMode, string> = {
  shadow: "Shadow (discover + qualify + draft only, nothing sent)",
  approval: "Approval (queue requires explicit admin approval to send)",
  limited_autonomous: "Limited Autonomous (sends automatically within conservative caps)",
  normal: "Normal (operates at configured healthy volume)",
};

export function rolloutModeRank(mode: GrowthRolloutMode): number {
  return GROWTH_ROLLOUT_MODES.indexOf(mode);
}

/** The only modes `growthQueueBuilder.ts` is allowed to auto-promote `drafted` touches to `queued` under. */
export const GROWTH_AUTONOMOUS_ROLLOUT_MODES: readonly GrowthRolloutMode[] = ["limited_autonomous", "normal"];

// ---------------------------------------------------------------------------
// Touches / jobs
// ---------------------------------------------------------------------------

export type GrowthTouchStatus =
  | "drafted"
  | "queued"
  | "claimed"
  | "sending"
  | "sent"
  | "delivered"
  | "bounced"
  | "failed"
  | "canceled";

export const GROWTH_TOUCH_STATUSES: readonly GrowthTouchStatus[] = [
  "drafted",
  "queued",
  "claimed",
  "sending",
  "sent",
  "delivered",
  "bounced",
  "failed",
  "canceled",
];

export function isGrowthTouchStatus(value: string): value is GrowthTouchStatus {
  return (GROWTH_TOUCH_STATUSES as readonly string[]).includes(value);
}

export type GrowthJobType =
  | "qualify_lead"
  | "verify_email"
  | "build_campaign_queue"
  | "send_touch"
  | "schedule_followup"
  | "poll_replies"
  | "discover_leads";

export const GROWTH_JOB_TYPES: readonly GrowthJobType[] = [
  "qualify_lead",
  "verify_email",
  "build_campaign_queue",
  "send_touch",
  "schedule_followup",
  "poll_replies",
  "discover_leads",
];

export type GrowthJobStatus = "pending" | "claimed" | "succeeded" | "failed";
export const GROWTH_JOB_STATUSES: readonly GrowthJobStatus[] = ["pending", "claimed", "succeeded", "failed"];

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export type GrowthReplyCategory =
  | "interested"
  | "question"
  | "demo_requested"
  | "not_now"
  | "not_interested"
  | "unsubscribe"
  | "out_of_office"
  | "wrong_person"
  | "unknown";

export const GROWTH_REPLY_CATEGORIES: readonly GrowthReplyCategory[] = [
  "interested",
  "question",
  "demo_requested",
  "not_now",
  "not_interested",
  "unsubscribe",
  "out_of_office",
  "wrong_person",
  "unknown",
];

export function isGrowthReplyCategory(value: string): value is GrowthReplyCategory {
  return (GROWTH_REPLY_CATEGORIES as readonly string[]).includes(value);
}

export const GROWTH_REPLY_CATEGORY_LABELS: Record<GrowthReplyCategory, string> = {
  interested: "Interested",
  question: "Has a Question",
  demo_requested: "Demo Requested",
  not_now: "Not Right Now",
  not_interested: "Not Interested",
  unsubscribe: "Unsubscribe",
  out_of_office: "Out of Office",
  wrong_person: "Wrong Person",
  unknown: "Unknown",
};

/** Reply categories that immediately move the lead to `unsubscribed` rather than merely `replied`. */
export const GROWTH_REPLY_UNSUBSCRIBE_CATEGORIES: readonly GrowthReplyCategory[] = ["unsubscribe"];

// ---------------------------------------------------------------------------
// Suppression / verification / bounces
// ---------------------------------------------------------------------------

export type GrowthSuppressionReason =
  | "unsubscribe"
  | "hard_bounce"
  | "complaint"
  | "manual"
  | "not_interested"
  | "legal_compliance"
  | "existing_customer"
  | "invalid_contact";

export const GROWTH_SUPPRESSION_REASONS: readonly GrowthSuppressionReason[] = [
  "unsubscribe",
  "hard_bounce",
  "complaint",
  "manual",
  "not_interested",
  "legal_compliance",
  "existing_customer",
  "invalid_contact",
];

export function isGrowthSuppressionReason(value: string): value is GrowthSuppressionReason {
  return (GROWTH_SUPPRESSION_REASONS as readonly string[]).includes(value);
}

export type GrowthEmailVerificationResult = "valid" | "invalid" | "risky" | "unknown";
export const GROWTH_EMAIL_VERIFICATION_RESULTS: readonly GrowthEmailVerificationResult[] = [
  "valid",
  "invalid",
  "risky",
  "unknown",
];

/** Whether a verification result is conservative enough to send to by default — risky/unknown are configurable, but default to NOT sendable (spec §5: "conservative"). */
export const GROWTH_SENDABLE_VERIFICATION_RESULTS: readonly GrowthEmailVerificationResult[] = ["valid"];

export type GrowthBounceType = "hard" | "soft" | "blocked" | "provider_rejection";
export const GROWTH_BOUNCE_TYPES: readonly GrowthBounceType[] = ["hard", "soft", "blocked", "provider_rejection"];

/** Bounce types that cause immediate suppression — spec §19: "Hard bounced addresses should be immediately suppressed." `blocked`/`provider_rejection` are conservatively treated the same way; only `soft` is not auto-suppressing. */
export const GROWTH_IMMEDIATE_SUPPRESSION_BOUNCE_TYPES: readonly GrowthBounceType[] = ["hard", "blocked", "provider_rejection"];

// ---------------------------------------------------------------------------
// Defaults (all overridable via growth_settings / growth_campaigns rows —
// these are only the seed/fallback values)
// ---------------------------------------------------------------------------

export const GROWTH_DEFAULTS = {
  /** Spec §24 — the starting planning assumption, replaced by real trailing performance once enough data exists. */
  planningConversionRate: 0.01,
  targetCustomersPerWeek: 1,
  sendingDaysPerWeek: 5,
  /** Spec §20 — "substantially below 0.3%." */
  complaintRateWarningThreshold: 0.001,
  bounceRateWarningThreshold: 0.05,
  /**
   * Adjustment #12 — minimum contacted-with-resolved-outcome leads before
   * the goal calculator shows an "Actual" rate instead of the planning
   * assumption. Below ~30 trials a single conversion swings the observed
   * rate by several points, which would make a derived "required leads/
   * week" number noise rather than a plan.
   */
  minSampleSizeForActualRate: 30,
  maxTouches: 4,
  minDaysBetweenTouches: 3,
  /** Touch 2 ~3-4 business days after touch 1, touch 3 ~7 days after that, optional touch 4 as a final close-out — spec §14, all configurable per campaign. */
  defaultFollowUpOffsetsDays: [0, 4, 11, 18] as const,
  /** Job-claim lease duration — see growthJobs.ts. */
  jobLockMinutes: 5,
  jobMaxAttempts: 5,
  jobBatchSize: 25,
} as const;
