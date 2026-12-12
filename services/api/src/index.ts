// Public surface of services/api. Only this file should be imported from
// apps/app — never a path into db/, repositories/, or auth/ directly. Those
// stay internal so the "everything is scoped by an AuthSession, derived
// from a validated cookie, never from client input" rule can't be
// accidentally bypassed by reaching past the service layer.

export { getDb, type Queryable } from "./db/pg/client";
export { SESSION_COOKIE_NAME, type AuthSession } from "./auth/session";
export type { AuthUser } from "./types";

export {
  signUp,
  logIn,
  logOut,
  resolveSession,
  getCurrentUser,
  setPassword,
  isAdminSession,
  type SignUpInput,
  type LogInInput,
  type AuthResult,
  type CurrentUserInfo,
} from "./services/auth";

export {
  getCurrentBusiness,
  updateCurrentBusiness,
  updateSmsNotificationSettings,
  completeOnboarding,
  getDefaultPublicBusiness,
  resolveEmbedBusiness,
  resolvePublicBusinessSummary,
  recordEmbedFirstExternalLoad,
  type UpdateBusinessInput,
  type UpdateSmsNotificationSettingsInput,
  type CompleteOnboardingInput,
} from "./services/business";

// TallyVis V2 Phase 4 (2026-12) — self-service onboarding wizard & test
// estimate. See docs/decisions/0050.
export {
  getOnboardingStatus,
  confirmOnboardingStageForSession,
  deriveOnboardingStatus,
  type OnboardingStatus,
  type OnboardingStage,
} from "./services/onboarding";
export { runTestEstimate, type TestEstimateInput, type TestEstimateResult } from "./services/testEstimate";
export { runLifecycleEmailSweep, type LifecycleSweepResult } from "./services/lifecycleEmails";

export {
  getActivationStatus,
  type ActivationStatus,
  type OnboardingProgress,
} from "./services/activation";

export {
  listCustomers,
  getCustomer,
  findOrCreateCustomer,
  updateCustomer,
  isCustomerSmsEligible,
} from "./services/customers";

// V1 customer-facing SMS messaging program (see customerSms.ts for the full
// design note, and docs/decisions/0031-customer-sms-v1-messaging-program.md/
// 0032-sms-stop-start-sync.md for what's actually active). Wired triggers:
// `sendOptInConfirmationSms` to `createQuotePublic` below,
// `sendEstimateReadySms` to `updateQuoteStatus`'s transition into
// "approved" (NOT to quote creation — see that function's own comment),
// and `sendPostServiceThankYouSms` to `recordJobOutcome`'s transition into
// "completed". All three are re-exported mainly so tests can exercise them
// directly. `sendAppointmentConfirmationSms`/`sendAppointmentReminderSms`/
// `sendOnTheWaySms` have NO wired trigger (no appointment/scheduling data
// model, no background-job infrastructure, no "on the way" job-status
// action exist in this codebase) and are NOT part of the active V1
// campaign — exported only so a future feature that adds one of those
// doesn't have to rebuild the consent/eligibility-gated sender from
// scratch.
export {
  sendOptInConfirmationSms,
  sendEstimateReadySms,
  sendAppointmentConfirmationSms,
  sendAppointmentReminderSms,
  sendOnTheWaySms,
  sendPostServiceThankYouSms,
  type AppointmentSmsDetails,
} from "./services/customerSms";

export { handleTwilioSmsWebhook, TwilioWebhookVerificationError, type SmsOptEventResult } from "./services/smsWebhooks";

export {
  getActiveConfiguration,
  getActiveConfigurationForBusiness,
  getConfigurationById,
  saveNewPricingConfigurationVersion,
} from "./services/pricing";

export {
  listQuotes,
  getQuote,
  createQuote,
  createQuotePublic,
  updateQuotePublic,
  updateQuoteAnalysis,
  recalculateQuoteEstimate,
  updateQuoteCustomer,
  updateQuoteStatus,
  getQuoteAiObservation,
  type CreateQuoteInput,
} from "./services/quotes";

export { getQuotePhoto, type PendingQuotePhoto } from "./services/quotePhotos";
export { type StoredPhoto } from "./storage";

export {
  recordJobOutcome,
  getJobOutcome,
  getQuoteObservationComparison,
  listQuotesWithOutcomes,
  type JobOutcome,
  type JobOutcomeStatus,
  type SaveJobOutcomeInput,
  type QuoteWithOutcomeSummary,
  type ObservationComparisonRow,
} from "./services/jobOutcomes";

// Final validation & launch-readiness phase (2026-09) — internal estimator
// benchmark harness (/dashboard/testing). See services/benchmarkCases.ts.
export {
  saveBenchmarkCase,
  listBenchmarkCases,
  deleteBenchmarkCase,
  computeBenchmarkMetrics,
  type BenchmarkCondition,
  type BenchmarkCase,
  type BenchmarkGroundTruth,
  type BenchmarkAiSummary,
  type BenchmarkConfirmedResult,
  type SaveBenchmarkCaseInput,
  type BenchmarkMetrics,
  type BenchmarkConditionBreakdown,
  type EvidenceTierBreakdown,
  type FollowUpPhotoStats,
} from "./services/benchmarkCases";

export {
  getShareLinkStatus,
  generateShareLink,
  revokeShareLink,
  getQuoteByShareToken,
  acceptQuoteByToken,
  declineQuoteByToken,
  requestQuoteChangesByToken,
  type ShareLinkStatus,
  type ShareLinkResult,
  type PublicQuoteView,
  type PublicBusinessSummary,
} from "./services/quoteSharing";

// AI-related types re-exported from @tallyvis/ai so apps/app depends on this
// package for anything AI-related, never on @tallyvis/ai directly — see
// docs/decisions/0013-ai-analysis-foundation.md.
export type {
  RawPropertyObservation,
  ObservedValue,
  EvidenceAssessment,
  EvidenceCoverage,
  EvidenceIssue,
  OverallEvidence,
} from "@tallyvis/ai";
export { describeEvidenceGaps } from "@tallyvis/ai";

export {
  analyzePropertyForBusiness,
  analyzePropertyPublic,
  AiProviderError,
  type AnalyzePropertyInput,
  type AnalyzePropertyResult,
  type AiErrorCategory,
} from "./services/aiAnalysis";

// Phase 14 — account recovery, notifications, billing/subscriptions, and
// website-embed foundation. See
// docs/decisions/0016-onboarding-billing-embed.md.

export { requestPasswordReset, resetPassword } from "./services/passwordReset";

export { NotificationError, isUsingDevEmailProvider, type NotificationErrorCategory } from "./notifications";
export { isUsingDevSmsProvider } from "./notifications/sms";

export { sendQuoteEmail, type QuoteEmailResult } from "./services/quoteEmail";

export {
  getSubscription,
  getSubscriptionReconciled,
  resolveEffectiveStatus,
  hasProductAccess,
  isTrialEligible,
  startTrial,
  listBillingCharges,
  billingConfigured,
  createCheckoutSessionForPlan,
  createInstallationCheckoutSession,
  chooseSelfInstall,
  createBillingPortalSession,
  type Subscription,
  type SubscriptionStatus,
  type BillingCharge,
} from "./services/subscriptions";

export { BillingProviderError, type BillingErrorCategory } from "./billing";

export { handleStripeWebhook, WebhookVerificationError } from "./services/billingWebhooks";
export { isWebhookConfigured } from "./billing";

export { deleteAccount, AccountDeletionError } from "./services/accountDeletion";

// TallyVis V2 Phase 3 (2026-12) — centralized entitlement/usage authority.
// See `services/entitlements.ts`'s own module comment for the full state
// machine; `apps/app` reads ONLY through these, never re-deriving access.
export {
  resolveEntitlementState,
  hasAccessForState,
  hasBrandingRemovalEntitlement,
  getEntitlementStateForSession,
  getAiUsageSummaryForSession,
  EntitlementError,
  type EntitlementState,
} from "./services/entitlements";

export {
  generateRandomToken,
  generatePkcePair,
  buildGoogleAuthorizationUrl,
  exchangeCodeForIdToken,
  verifyGoogleIdToken,
  GoogleAuthError,
  type PkcePair,
  type VerifiedGoogleIdentity,
} from "./auth/googleOAuth";

export { signInWithGoogle, GoogleSignInError, type GoogleAuthOutcome } from "./services/googleAuth";

// Internal TallyVis CEO/Admin dashboard (see
// docs/decisions/0035-admin-dashboard.md). Every function below
// independently re-verifies the caller's session is an admin
// (`isAdminSession`) before returning any cross-tenant data — see
// services/admin.ts's own header comment.
export {
  getAdminOverview,
  listBusinessesAdmin,
  getBusinessDetailAdmin,
  listSubscriptionsAdmin,
  listRecentActivityAdmin,
  calculateMrrBreakdown,
  calculateActivationSummary,
  isSubscriptionPastDue,
  type AdminOverview,
  type AdminActivationSummary,
  type AdminSubscriptionStatusCounts,
  type AdminBusinessListResult,
  type ListBusinessesAdminInput,
  type AdminBusinessDetail,
  type AdminSubscriptionRow,
  type MrrBreakdown,
} from "./services/admin";
export type {
  AdminBusinessCounts,
  AdminActivationRow,
  AdminQuoteCounts,
  AdminBusinessListRow,
  AdminBusinessSortBy,
  AdminSortDirection,
  AdminRecentEventRow,
} from "./repositories/admin";

// Business feedback / bug-report channel (production hardening — see
// docs/decisions/0039-embed-logo-signup-notifications-and-feedback.md).
export {
  submitFeedback,
  listFeedbackAdmin,
  type Feedback,
  type FeedbackType,
  type SubmitFeedbackInput,
} from "./services/feedback";

// TallyVis Founding Creator Program (see
// docs/decisions/0040-creator-affiliate-program.md).
export {
  resolveEligibleCreatorBySlug,
  recordReferralClick,
  type ReferralResolution,
  type PendingReferralAttribution,
} from "./services/creatorReferrals";

// Marketing acquisition attribution (SEO Growth Engine phase 2 — see
// docs/decisions/0048-acquisition-attribution.md). Deliberately separate
// from the Founding Creator Program exports above.
export { type PendingAcquisitionAttribution } from "./services/acquisitionAttribution";
export { getAcquisitionOverview, type AcquisitionOverview, type AcquisitionSourceSummary } from "./services/acquisitionOverview";
export { type BusinessAcquisition } from "./repositories/businessAcquisition";
export {
  createCreatorAdmin,
  updateCreatorAdmin,
  linkCreatorBusinessAdmin,
  setCreatorComplimentaryAccessAdmin,
  hasComplimentaryAccess,
  listCreatorsAdmin,
  getCreatorDetailAdmin,
  markCommissionPaidAdmin,
  recordCreatorActivityAdmin,
  firstActivityMonthStart,
  isCommissionPayable,
  type Creator,
  type CreatorStatus,
  type CreatorReferral,
  type CreatorCommission,
  type CreatorCommissionStatus,
  type CreatorCommissionAdjustment,
  type CreatorCommissionAdjustmentReason,
  type CreateCreatorInput,
  type UpdateCreatorAdminInput,
  type RecordCreatorActivityInput,
  type CreatorAdminListRow,
  type CreatorProgramOverview,
  type CreatorAdminListResult,
  type CreatorReferralDetailRow,
  type CreatorAdminDetail,
} from "./services/creators";

export {
  getSalesProspectById,
  getSalesProspectDetailAdmin,
  updateSalesProspectAdmin,
  listProspectQueueAdmin,
  previewProspectImportAdmin,
  commitProspectImportAdmin,
  type SalesProspect,
  type SalesQueueRow,
  type UpdateSalesProspectAdminInput,
  type SalesQueueEntry,
  type ProspectImportRowStatus,
  type ClassifiedProspectImportRow,
  type ProspectImportClassification,
  type ProspectImportResult,
  type SalesProspectDetail,
} from "./services/salesProspects";

export {
  startSalesCallAdmin,
  getActiveSalesCallAdmin,
  getSalesCallDetailAdmin,
  endSalesCallAdmin,
  listFollowUpsDueAdmin,
  getSalesMetricsAdmin,
  getTodaySalesSummaryAdmin,
  type SalesCall,
  type SalesCallDetail,
  type EndSalesCallAdminInput,
  type FollowUpDueEntry,
  type SalesMetricsPeriod,
  type SalesMetrics,
  type TodaySalesSummary,
} from "./services/salesCalls";

export {
  getCreatorProspectById,
  getCreatorProspectDetailAdmin,
  updateCreatorProspectAdmin,
  listCreatorOutreachQueueAdmin,
  previewCreatorProspectImportAdmin,
  commitCreatorProspectImportAdmin,
  convertProspectToCreatorAdmin,
  normalizeEmail as normalizeCreatorProspectEmail,
  isSafeHttpUrl,
  normalizeProfileUrl,
  type CreatorProspect,
  type CreatorOutreachQueueRow,
  type CreatorProspectDetail,
  type UpdateCreatorProspectAdminInput,
  type CreatorOutreachQueueEntry,
  type CreatorProspectImportRowStatus,
  type ClassifiedCreatorProspectImportRow,
  type CreatorProspectImportClassification,
  type CreatorProspectImportResult,
  type ConvertCreatorProspectInput,
} from "./services/creatorProspects";

// First-time dashboard tour (pre-launch UX pass — see migration 0019).
export {
  getDashboardTourStatus,
  skipDashboardTour,
  completeDashboardTour,
  type DashboardTourStatus,
} from "./services/dashboardTour";

export {
  recordCreatorOutreachActivityAdmin,
  listCreatorFollowUpsDueAdmin,
  getCreatorOutreachMetricsAdmin,
  type CreatorOutreachActivity,
  type RecordCreatorOutreachActivityInput,
  type CreatorFollowUpDueEntry,
  type CreatorOutreachMetrics,
} from "./services/creatorOutreachActivities";

// Founding Creator Applications V1 — the inbound counterpart to the
// Outreach Tracker above (see
// docs/decisions/0043-creator-applications.md).
export {
  submitCreatorApplicationPublic,
  listCreatorApplicationsAdmin,
  getCreatorApplicationDetailAdmin,
  countPendingCreatorApplicationsAdmin,
  rejectCreatorApplicationAdmin,
  approveCreatorApplicationAdmin,
  type CreatorApplication,
  type CreatorApplicationStatusFilter,
  type SubmitCreatorApplicationInput,
  type RejectCreatorApplicationInput,
  type ApproveCreatorApplicationInput,
} from "./services/creatorApplications";

// Autonomous Growth Engine, Phase 1 — internal lead-gen/outbound-email
// system (see docs/decisions/0044-autonomous-growth-engine.md). Every
// exported function below independently re-checks admin access, the
// same defense-in-depth every other admin service in this codebase
// establishes; internal (non-admin-gated) functions are only ever
// called from other admin-gated services or from CRON_SECRET-verified
// cron routes.
export {
  createGrowthLeadAdmin,
  getGrowthLeadDetailAdmin,
  listGrowthLeadsAdmin,
  updateGrowthLeadAdmin,
  addPersonalizationFactAdmin,
  computeGrowthLeadScore,
  scoreGrowthLeadAdmin,
  rejectGrowthLeadAdmin,
  refreshGrowthLeadResearchAdmin,
  type GrowthLead,
  type PersonalizationFact,
  type GrowthLeadDetail,
  type UpdateGrowthLeadAdminInput,
  type AddPersonalizationFactAdminInput,
  type ScoreReasonEntry,
  type CreateGrowthLeadAdminInput,
} from "./services/growthLeads";

export { listGrowthLeadContacts, normalizeGrowthEmail, type GrowthLeadContact } from "./services/growthLeadContacts";

export { getLeadResearchRecord, type GrowthLeadResearchRecord } from "./services/growthLeadResearch";

export {
  createGrowthCampaignAdmin,
  listGrowthCampaignsAdmin,
  getGrowthCampaignAdmin,
  updateGrowthCampaignAdmin,
  setGrowthCampaignActiveAdmin,
  setGrowthCampaignRolloutModeAdmin,
  type GrowthCampaign,
  type FollowUpStep,
} from "./services/growthCampaigns";

export {
  createGrowthSendingAccountAdmin,
  listGrowthSendingAccountsAdmin,
  updateGrowthSendingAccountAdmin,
  recordGrowthDeliverabilityCheckAdmin,
  getLatestGrowthDeliverabilityCheckAdmin,
  type GrowthSendingAccount,
  type GrowthDeliverabilityCheck,
  type CreateGrowthSendingAccountAdminInput,
  type UpdateGrowthSendingAccountAdminInput,
  type RecordGrowthDeliverabilityCheckAdminInput,
} from "./services/growthSendingAccounts";

export {
  getGrowthSettingsAdmin,
  getGrowthComplianceSettingsAdmin,
  isComplianceConfigured,
  setGrowthComplianceSettingsAdmin,
  getAutonomousRolloutBlockers,
  setGlobalRolloutModeAdmin,
  setGlobalKillSwitchAdmin,
  updateGrowthPlanningSettingsAdmin,
  type GrowthSettings,
  type GrowthComplianceSettings,
  type SetGrowthComplianceSettingsAdminInput,
  type UpdateGrowthPlanningSettingsAdminInput,
} from "./services/growthSettings";

export { addGrowthSuppressionAdmin, listGrowthSuppressionAdmin, type GrowthSuppressionEntry, type AddGrowthSuppressionAdminInput } from "./services/growthSuppression";

export { recordGrowthReplyAdmin, listGrowthRepliesAdmin, type GrowthReply, type RecordGrowthReplyAdminInput } from "./services/growthReplies";

export { previewOutboundBatchAdmin, type EligibilityResult, type PreviewEntry } from "./services/growthEligibility";

export {
  previewGrowthLeadImportAdmin,
  commitGrowthLeadImportAdmin,
  type GrowthLeadImportRowStatus,
  type ClassifiedGrowthLeadImportRow,
  type GrowthLeadImportClassification,
  type GrowthLeadImportResult,
} from "./services/growthImport";

export { linkGrowthLeadToExistingBusinessAdmin, convertGrowthLeadToCreatorAdmin, type ConvertGrowthLeadToCreatorInput } from "./services/growthConversion";

export { getGrowthAnalyticsOverviewAdmin, getGoalCalculatorResultAdmin, type GrowthAnalyticsOverview, type GrowthPeriodMetrics, type GoalCalculatorResult } from "./services/growthAnalytics";

export { listRecentGrowthJobsAdmin, listFailedGrowthJobsAdmin, type GrowthJob } from "./services/growthJobs";

export { listGrowthQueueAdmin, approveAndSendGrowthTouchAdmin } from "./services/growthQueueBuilder";
export { runLeadDiscoveryForCampaignAdmin, type DiscoveryRunSummary } from "./services/growthDiscovery";
export { checkGrowthSendingDomainDns, type GrowthDnsCheckResult, type GrowthDnsCheckStatus } from "./services/growthDnsCheck";
export type { GrowthTouch } from "./repositories/growthTouches";

export { handleGrowthUnsubscribeToken } from "./services/growthUnsubscribe";

// Autonomous Growth Engine, Phase 2 (see
// docs/decisions/0045-growth-engine-phase-2-providers.md) — Gmail OAuth
// connect flow. `buildGmailAuthorizationUrl`/`exchangeGmailCodeForTokens`/
// `getGmailProfileEmail` are the low-level Google calls (used only by
// the `/api/growth/gmail-oauth/{start,callback}` routes); the
// `*Admin`/`connectGrowthGmailAccount` functions own the actual
// credential lifecycle.
export {
  buildGmailAuthorizationUrl,
  exchangeGmailCodeForTokens,
  getGmailProfileEmail,
  GROWTH_GMAIL_SCOPES,
} from "./growthProviders/googleOAuthClient";
export {
  connectGrowthGmailAccount,
  disconnectGrowthGmailAccountAdmin,
  getGrowthGmailConnectionAdmin,
  type ConnectGrowthGmailAccountInput,
} from "./services/growthGmailConnection";
export type { GrowthSendingAccountCredential } from "./repositories/growthSendingAccountCredentials";

// Cron-only entry points — called exclusively from
// apps/app/src/app/api/cron/growth-*/route.ts after that route verifies
// CRON_SECRET; never reachable from a client request.
export {
  runGrowthQualifySweep,
  runGrowthVerifySweep,
  runGrowthQueueSweep,
  runGrowthFollowUpSweep,
  runGrowthSendSweep,
  runGrowthRepliesPoll,
  runGrowthDiscoverSweep,
} from "./services/growthCron";
