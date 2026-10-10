import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import * as leadsRepo from "../repositories/growthLeads";
import * as touchesRepo from "../repositories/growthTouches";
import * as repliesRepo from "../repositories/growthReplies";
import { getGrowthSettingsInternal } from "./growthSettings";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). This module is
 * READ-ONLY with respect to campaign configuration (adjustment #13) —
 * it computes and displays numbers, and has no import of
 * `growthCampaigns.ts`'s mutation functions, so it is structurally
 * incapable of auto-adjusting a campaign's sending caps based on
 * observed conversion. Analytics are computed on demand ("fetch flat
 * rows, aggregate in JS"), matching `repositories/admin.ts`'s
 * established convention — no snapshot/rollup table.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export interface GrowthPeriodMetrics {
  leadsDiscovered: number;
  leadsQualified: number;
  qualificationRate: number;
  emailsSent: number;
  emailsBounced: number;
  emailsFailed: number;
  replies: number;
  positiveReplies: number;
  unsubscribes: number;
  converted: number;
}

async function computeMetricsSince(db: Queryable, sinceIso: string): Promise<GrowthPeriodMetrics> {
  const leadStatusCounts = await leadsRepo.countGrowthLeadsByStatus(db, sinceIso);
  const leadsDiscovered = leadStatusCounts.reduce((sum, r) => sum + r.count, 0);
  const touches = await touchesRepo.listAllGrowthTouches(db, sinceIso);
  const replies = await repliesRepo.listAllGrowthReplies(db, 5000);
  const repliesInWindow = replies.filter((r) => r.receivedAt >= sinceIso);

  const leads = await leadsRepo.listGrowthLeads(db, { limit: 10_000 });
  const leadsInWindow = leads.filter((l) => l.discoveredAt >= sinceIso);
  const leadsQualified = leadsInWindow.filter((l) => l.qualificationStatus === "qualified" || l.qualificationStatus === "high_priority").length;

  return {
    leadsDiscovered,
    leadsQualified,
    qualificationRate: leadsDiscovered > 0 ? leadsQualified / leadsDiscovered : 0,
    emailsSent: touches.filter((t) => t.status === "sent" || t.status === "delivered").length,
    emailsBounced: touches.filter((t) => t.status === "bounced").length,
    emailsFailed: touches.filter((t) => t.status === "failed").length,
    replies: repliesInWindow.length,
    positiveReplies: repliesInWindow.filter((r) => r.category === "interested" || r.category === "demo_requested").length,
    unsubscribes: repliesInWindow.filter((r) => r.category === "unsubscribe").length,
    converted: leadsInWindow.filter((l) => l.convertedAt).length,
  };
}

export interface GrowthAnalyticsOverview {
  today: GrowthPeriodMetrics;
  thisWeek: GrowthPeriodMetrics;
  last30Days: GrowthPeriodMetrics;
  funnel: { discovered: number; qualified: number; contacted: number; replied: number; interested: number; converted: number };
}

export async function getGrowthAnalyticsOverviewAdmin(db: Queryable, session: AuthSession): Promise<GrowthAnalyticsOverview> {
  await requireAdmin(db, session);
  const [today, thisWeek, last30Days] = await Promise.all([
    computeMetricsSince(db, daysAgoIso(1)),
    computeMetricsSince(db, daysAgoIso(7)),
    computeMetricsSince(db, daysAgoIso(30)),
  ]);

  const leads = await leadsRepo.listGrowthLeads(db, { limit: 10_000 });
  const funnel = {
    discovered: leads.length,
    qualified: leads.filter((l) => l.qualificationStatus === "qualified" || l.qualificationStatus === "high_priority").length,
    contacted: leads.filter((l) => l.lastContactedAt).length,
    replied: leads.filter((l) => l.repliedAt).length,
    interested: leads.filter((l) => l.status === "interested" || l.status === "demo_requested").length,
    converted: leads.filter((l) => l.convertedAt).length,
  };

  return { today, thisWeek, last30Days, funnel };
}

export interface GoalCalculatorResult {
  targetCustomersPerWeek: number;
  conversionRateSource: "actual" | "planning_assumption";
  conversionRate: number;
  sampleSize: number;
  minSampleSizeRequired: number;
  requiredQualifiedLeadsPerWeek?: number;
  requiredQualifiedLeadsPerDay?: number;
  insufficientData: boolean;
}

/**
 * Spec section 23/24 + adjustments #12/#13. "Sample size" is the count
 * of qualified leads contacted long enough ago to have a resolved
 * outcome (converted or not) — a lead contacted yesterday hasn't had a
 * chance to convert yet, so it would silently depress the observed rate
 * if counted. "Resolved" here means contacted at least 30 days ago,
 * which is a reasonable upper bound on a short B2B sales cycle for this
 * product; shorter actual cycles just make the estimate conservative.
 */
export async function getGoalCalculatorResultAdmin(db: Queryable, session: AuthSession): Promise<GoalCalculatorResult> {
  await requireAdmin(db, session);
  const settings = await getGrowthSettingsInternal(db);
  const leads = await leadsRepo.listGrowthLeads(db, { limit: 10_000 });

  const resolvedCutoff = daysAgoIso(30);
  const resolvedContacted = leads.filter((l) => l.lastContactedAt && l.lastContactedAt <= resolvedCutoff);
  const sampleSize = resolvedContacted.length;
  const conversions = resolvedContacted.filter((l) => l.convertedAt).length;

  const insufficientData = sampleSize < settings.minSampleSizeForActualRate;
  const conversionRate = insufficientData ? settings.planningConversionRate : conversions / sampleSize;
  const conversionRateSource: "actual" | "planning_assumption" = insufficientData ? "planning_assumption" : "actual";

  const result: GoalCalculatorResult = {
    targetCustomersPerWeek: settings.targetCustomersPerWeek,
    conversionRateSource,
    conversionRate,
    sampleSize,
    minSampleSizeRequired: settings.minSampleSizeForActualRate,
    insufficientData,
  };

  if (conversionRate > 0) {
    const requiredPerWeek = settings.targetCustomersPerWeek / conversionRate;
    result.requiredQualifiedLeadsPerWeek = Math.ceil(requiredPerWeek);
    result.requiredQualifiedLeadsPerDay = Math.ceil(requiredPerWeek / Math.max(1, settings.sendingDaysPerWeek));
  }

  return result;
}
