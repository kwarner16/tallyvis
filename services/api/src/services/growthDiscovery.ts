import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import * as campaignsRepo from "../repositories/growthCampaigns";
import { discoverLeads } from "../growthProviders/leadDiscovery";
import { createGrowthLeadInternal, SkippedSuppressedCandidateError } from "./growthLeads";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). The
 * `discover_leads` job handler — invoked by a Vercel Cron route via
 * `growthCron.ts`, mirroring `growthQueueBuilder.ts`'s
 * `build_campaign_queue` shape exactly (a per-campaign sweep). Calls
 * the SAME `discoverLeads()` provider abstraction Phase 1 defined, then
 * funnels every candidate through `createGrowthLeadInternal` — the one
 * place dedup/suppression-at-creation logic lives, never a second copy
 * for this path. Discovery creates CANDIDATES only: a newly created
 * lead starts in `discovered`/`unscored`, exactly like one created any
 * other way, and still has to clear qualification and every
 * `evaluateOutboundEligibility` check before it is ever contactable.
 */

const DISCOVERY_BATCH_SIZE = 25;

export interface DiscoveryRunSummary {
  found: number;
  created: number;
  duplicates: number;
  suppressed: number;
  /**
   * Set ONLY when discovery never actually ran (campaign missing/
   * inactive/no query configured) — distinguishes "ran and found
   * nothing" from "never attempted," which previously looked identical
   * (all-zero) and gave no signal of why. Found during the first real
   * Shadow-mode diagnosis (see docs/decisions/0045-growth-engine-phase-2-providers.md).
   */
  skippedReason?: string;
}

export async function runLeadDiscoveryForCampaign(db: Queryable, campaignId: string): Promise<DiscoveryRunSummary> {
  const campaign = await campaignsRepo.getGrowthCampaignById(db, campaignId);
  const summary: DiscoveryRunSummary = { found: 0, created: 0, duplicates: 0, suppressed: 0 };
  if (!campaign) {
    summary.skippedReason = "Campaign not found.";
    return summary;
  }
  if (!campaign.active) {
    summary.skippedReason = "Campaign is not active — activate it before running discovery.";
    return summary;
  }
  if (!campaign.discoveryQuery?.trim()) {
    summary.skippedReason = "No discovery query configured for this campaign.";
    return summary;
  }

  const candidates = await discoverLeads({
    leadType: campaign.leadType as "sales" | "creator",
    keywords: [campaign.discoveryQuery],
    location: campaign.discoveryLocation,
    limit: DISCOVERY_BATCH_SIZE,
  });
  summary.found = candidates.length;

  for (const candidate of candidates) {
    if (!candidate.companyName && !candidate.domain) continue;
    try {
      await createGrowthLeadInternal(
        db,
        {
          leadType: campaign.leadType,
          companyName: candidate.companyName ?? candidate.domain,
          website: candidate.website,
          domain: candidate.domain,
          city: candidate.city,
          state: candidate.state,
          source: candidate.source,
          sourceUrl: candidate.sourceUrl,
          discoveryMethod: candidate.source,
          campaignId: campaign.id,
        },
        undefined,
      );
      summary.created += 1;
    } catch (err) {
      if (err instanceof SkippedSuppressedCandidateError) {
        summary.suppressed += 1;
      } else {
        // Almost always "a lead for this domain/email already exists"
        // -- the normal, expected outcome for a candidate discovery
        // has already surfaced before. Never let one duplicate abort
        // the rest of the batch.
        summary.duplicates += 1;
      }
    }
  }

  return summary;
}

/** Manual "Run discovery now" trigger from the campaign detail page — same function the cron sweep calls, just admin-gated and synchronous so the admin sees the result immediately. */
export async function runLeadDiscoveryForCampaignAdmin(db: Queryable, session: AuthSession, campaignId: string): Promise<DiscoveryRunSummary> {
  if (!(await isAdminSession(db, session))) throw new Error("Admin access required.");
  return runLeadDiscoveryForCampaign(db, campaignId);
}
