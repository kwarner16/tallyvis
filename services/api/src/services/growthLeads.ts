import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import {
  GROWTH_SALES_SCORING_SIGNALS,
  GROWTH_CREATOR_SCORING_SIGNALS,
  qualificationStatusForScore,
  isGrowthLeadType,
} from "@tallyvis/config";
import { isAdminSession } from "./auth";
import * as leadsRepo from "../repositories/growthLeads";
import type { GrowthLead } from "../repositories/growthLeads";
import * as touchesRepo from "../repositories/growthTouches";
import * as repliesRepo from "../repositories/growthReplies";
import * as auditRepo from "../repositories/growthAuditLog";
import { addGrowthLeadContact, listGrowthLeadContacts, normalizeGrowthEmail, type GrowthLeadContact } from "./growthLeadContacts";
import { enqueueGrowthJob, enqueueGrowthJobIfAbsent } from "./growthJobs";
import { isAddressOrDomainSuppressed } from "./growthSuppression";
import { enrichGrowthLeadContactFromHunter } from "./growthContactEnrichment";
import { researchGrowthLeadWebsite, getLeadResearchRecord, invalidateGrowthLeadResearch } from "./growthLeadResearch";
import { LEAD_RESEARCH_SIGNAL_KEYS } from "../growthProviders/leadResearchAi";

export type { GrowthLead, PersonalizationFact } from "../repositories/growthLeads";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). A growth lead is
 * never itself a `Business`/`Creator` — see `services/growthConversion.ts`
 * for the one safe, explicit link.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

const NAME_MAX_LENGTH = 200;
const TEXT_MAX_LENGTH = 500;
function clean(value: string | undefined, maxLength: number): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function domainFromWebsite(website: string | undefined): string | undefined {
  if (!website) return undefined;
  try {
    const url = new URL(website.startsWith("http") ? website : `https://${website}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Create / dedup
// ---------------------------------------------------------------------------

export interface CreateGrowthLeadAdminInput {
  leadType: string;
  companyName?: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  title?: string;
  email?: string;
  website?: string;
  /** Used directly when there's a known domain but no full website URL yet (e.g. a bare Hunter Discover candidate). */
  domain?: string;
  phone?: string;
  city?: string;
  state?: string;
  country?: string;
  industry?: string;
  businessType?: string;
  source?: string;
  sourceUrl?: string;
  discoveryMethod?: string;
  campaignId?: string;
}

export interface CreateGrowthLeadInternalResult {
  lead: GrowthLead;
  created: boolean;
  skippedReason?: string;
}

/**
 * The ONE place dedup/suppression-at-creation logic lives — used by
 * both the admin-manual-create path below (`createGrowthLeadAdmin`)
 * AND the Phase 2 (ADR 0047) provider-discovery path
 * (`services/growthDiscovery.ts`), so a lead arriving from Hunter can
 * never bypass the exact same checks a manually-created one goes
 * through. Dedup is by normalized email OR, when there's no email yet
 * (the common case for a freshly-discovered company), by domain.
 * Company-name-only matches are NOT treated as duplicates here (too
 * many false positives for a one-off create — the import path's own
 * `possible_duplicate` review handles that case for bulk CSV/paste
 * imports instead).
 *
 * A candidate whose email (if any) is suppressed is never even
 * created — `created: false` with a reason, never a lead row at all
 * (spec Phase 2 section 1: "Do not bypass existing ... suppression ...
 * logic").
 */
export async function createGrowthLeadInternal(
  db: Queryable,
  input: CreateGrowthLeadAdminInput,
  actorUserId: string | undefined,
): Promise<CreateGrowthLeadInternalResult> {
  if (!isGrowthLeadType(input.leadType)) throw new Error(`Unknown lead type "${input.leadType}".`);

  const normalizedEmail = input.email ? normalizeGrowthEmail(input.email) : undefined;
  if (input.email && !normalizedEmail) throw new Error("Please enter a valid email address.");

  if (normalizedEmail) {
    if (await isAddressOrDomainSuppressed(db, normalizedEmail)) {
      throw new SkippedSuppressedCandidateError(`"${normalizedEmail}" is suppressed.`);
    }
    const existing = await leadsRepo.findGrowthLeadByPrimaryNormalizedEmail(db, normalizedEmail);
    if (existing) throw new Error(`A lead with this email already exists ("${existing.companyName ?? existing.id}").`);
  }

  const domain = domainFromWebsite(input.website) ?? input.domain;
  if (!normalizedEmail && domain) {
    const existingByDomain = await leadsRepo.findGrowthLeadByDomain(db, domain);
    if (existingByDomain) throw new Error(`A lead for domain "${domain}" already exists ("${existingByDomain.companyName ?? existingByDomain.id}").`);
  }

  const lead = await db.transaction(async (tx) => {
    const created = await leadsRepo.createGrowthLead(tx, {
      leadType: input.leadType,
      companyName: clean(input.companyName, NAME_MAX_LENGTH),
      contactName: clean(input.contactName, NAME_MAX_LENGTH),
      firstName: clean(input.firstName, NAME_MAX_LENGTH),
      lastName: clean(input.lastName, NAME_MAX_LENGTH),
      title: clean(input.title, NAME_MAX_LENGTH),
      website: clean(input.website, TEXT_MAX_LENGTH),
      domain,
      phone: clean(input.phone, TEXT_MAX_LENGTH),
      city: clean(input.city, NAME_MAX_LENGTH),
      state: clean(input.state, NAME_MAX_LENGTH),
      country: clean(input.country, NAME_MAX_LENGTH),
      industry: clean(input.industry, NAME_MAX_LENGTH),
      businessType: clean(input.businessType, NAME_MAX_LENGTH),
      source: clean(input.source, NAME_MAX_LENGTH),
      sourceUrl: clean(input.sourceUrl, TEXT_MAX_LENGTH),
      discoveryMethod: clean(input.discoveryMethod, NAME_MAX_LENGTH),
      campaignId: input.campaignId,
    });
    if (input.email) {
      await addGrowthLeadContact(tx, { leadId: created.id, email: input.email, isPrimary: true, source: input.source });
    }
    await auditRepo.recordGrowthAuditLogEntry(tx, {
      eventType: "lead_discovered",
      actorUserId,
      targetType: "growth_lead",
      targetId: created.id,
      details: { source: input.source ?? "manual", leadType: input.leadType },
    });
    await enqueueGrowthJob(tx, { jobType: "qualify_lead", targetType: "lead", targetId: created.id });
    return (await leadsRepo.getGrowthLeadById(tx, created.id)) ?? created;
  });
  return { lead, created: true };
}

/** Thrown by `createGrowthLeadInternal` when a candidate's email is suppressed — callers that want to silently skip rather than fail the whole batch (the discovery pipeline) catch this specifically. */
export class SkippedSuppressedCandidateError extends Error {}

export async function createGrowthLeadAdmin(db: Queryable, session: AuthSession, input: CreateGrowthLeadAdminInput): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const result = await createGrowthLeadInternal(db, input, session.userId);
  return result.lead;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export interface GrowthLeadDetail {
  lead: GrowthLead;
  contacts: GrowthLeadContact[];
  touches: touchesRepo.GrowthTouch[];
  replies: repliesRepo.GrowthReply[];
}

export async function getGrowthLeadDetailAdmin(db: Queryable, session: AuthSession, id: string): Promise<GrowthLeadDetail | undefined> {
  await requireAdmin(db, session);
  const lead = await leadsRepo.getGrowthLeadById(db, id);
  if (!lead) return undefined;
  const [contacts, touches, replies] = await Promise.all([
    listGrowthLeadContacts(db, id),
    touchesRepo.listGrowthTouchesByLeadId(db, id),
    repliesRepo.listGrowthRepliesByLeadId(db, id),
  ]);
  return { lead, contacts, touches, replies };
}

export async function listGrowthLeadsAdmin(db: Queryable, session: AuthSession, filter: leadsRepo.ListGrowthLeadsFilter = {}): Promise<GrowthLead[]> {
  await requireAdmin(db, session);
  return leadsRepo.listGrowthLeads(db, filter);
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

export interface UpdateGrowthLeadAdminInput {
  companyName?: string;
  contactName?: string;
  title?: string;
  owner?: string;
  researchSummary?: string;
  campaignId?: string | null;
}

export async function updateGrowthLeadAdmin(db: Queryable, session: AuthSession, id: string, input: UpdateGrowthLeadAdminInput): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const updated = await leadsRepo.updateGrowthLead(db, id, {
    owner: input.owner,
    researchSummary: clean(input.researchSummary, 4000),
    campaignId: input.campaignId,
  });
  if (!updated) throw new Error(`Lead "${id}" not found.`);
  return updated;
}

export interface AddPersonalizationFactAdminInput {
  fact: string;
  sourceType: string;
  sourceUrl?: string;
  confidence?: number;
}

/** Appends one evidence-backed fact (adjustment #6) — never overwrites existing facts, so evidence accumulates rather than being silently replaced. */
export async function addPersonalizationFactAdmin(db: Queryable, session: AuthSession, leadId: string, input: AddPersonalizationFactAdminInput): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) throw new Error(`Lead "${leadId}" not found.`);
  const facts = [...lead.personalizationFacts, { fact: input.fact.trim(), sourceType: input.sourceType, sourceUrl: input.sourceUrl, retrievedAt: new Date().toISOString(), confidence: input.confidence }];
  const updated = await leadsRepo.updateGrowthLead(db, leadId, { personalizationFacts: facts });
  return updated!;
}

// ---------------------------------------------------------------------------
// Scoring / qualification
// ---------------------------------------------------------------------------

export interface ScoreReasonEntry {
  key: string;
  label: string;
  points: number;
}

/** Pure — shared by the admin-driven scorer and the `qualify_lead` job handler, so both ever compute a score the exact same way. */
export function computeGrowthLeadScore(leadType: string, signalKeys: string[]): { score: number; reasons: ScoreReasonEntry[] } {
  const signals = leadType === "creator" ? GROWTH_CREATOR_SCORING_SIGNALS : GROWTH_SALES_SCORING_SIGNALS;
  const reasons: ScoreReasonEntry[] = [];
  let score = 0;
  for (const key of signalKeys) {
    const signal = (signals as Record<string, { points: number; label: string }>)[key];
    if (!signal) continue;
    score += signal.points;
    reasons.push({ key, label: signal.label, points: signal.points });
  }
  return { score: Math.max(0, Math.min(100, score)), reasons };
}

/**
 * Objectively-determinable signals from fields already stored on the
 * lead, PLUS (for sales leads) evidence-grounded signals from the
 * `researchGrowthLeadWebsite` step below when real evidence exists —
 * see docs/decisions/0048-growth-engine-evidence-grounded-qualification.md.
 * Still never guesses: a signal only auto-fires from research when
 * that research actually found supporting evidence (`value: true`);
 * absent/failed research or an "unknown" result contributes nothing,
 * same as before this phase. `scoreGrowthLeadAdmin` below remains the
 * human override/escalation path for anything evidence can't settle.
 */
function autoDetectableSignalKeys(lead: GrowthLead): string[] {
  const keys: string[] = [];
  if (lead.leadType === "creator") {
    if (lead.primaryNormalizedEmail || lead.sourceUrl) keys.push("identifiableContact");
    if (!lead.primaryNormalizedEmail && !lead.sourceUrl) keys.push("invalidContact");
    return keys;
  }

  if (lead.primaryNormalizedEmail) keys.push("relevantEmail");
  if (lead.contactName || lead.firstName) keys.push("identifiableContact");
  if (!lead.primaryNormalizedEmail && !lead.phone && !lead.website) keys.push("noUsefulContact");

  const research = getLeadResearchRecord(lead);
  if (research) {
    // `workingWebsite` now reflects whether research actually managed to
    // retrieve a page, not just whether a `website` string was entered —
    // a lead whose site is down no longer gets credit for "working."
    if (research.pagesFetched.length > 0) keys.push("workingWebsite");
    for (const key of LEAD_RESEARCH_SIGNAL_KEYS) {
      if (research.signals[key]?.value === true) keys.push(key);
    }
  } else if (lead.website) {
    // Research hasn't run (or this lead predates the research step) —
    // fall back to the original, pre-Phase-3 field-presence check
    // rather than silently losing the signal.
    keys.push("workingWebsite");
  }

  return keys;
}

/** The `qualify_lead` job handler — see growthCron.ts. Intentionally conservative; see `autoDetectableSignalKeys`'s own comment. */
export async function autoQualifyGrowthLead(db: Queryable, leadId: string): Promise<void> {
  let lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) return;
  if (lead.qualificationStatus !== "unscored") return;

  // Phase 2 (ADR 0047) -- contact enrichment runs ONCE, right before
  // scoring, so a freshly-discovered lead that still has no contact
  // gets a real chance at one before `relevantEmail`/`identifiableContact`
  // are evaluated below. A no-op for a lead that already has a
  // contact, isn't a sales lead, or has no domain to search.
  await enrichGrowthLeadContactFromHunter(db, leadId);
  lead = (await leadsRepo.getGrowthLeadById(db, leadId)) ?? lead;

  // Evidence-grounded qualification research (see
  // docs/decisions/0048-growth-engine-evidence-grounded-qualification.md)
  // -- right after contact enrichment (which may have just set a
  // name/email) and right before scoring, so the score below reflects
  // whatever evidence research was able to gather. Folded into THIS
  // existing job rather than a new job type/lifecycle stage; a research
  // failure never blocks scoring from proceeding — see
  // `researchGrowthLeadWebsite`'s own comment.
  await researchGrowthLeadWebsite(db, leadId);
  lead = (await leadsRepo.getGrowthLeadById(db, leadId)) ?? lead;

  const { score, reasons } = computeGrowthLeadScore(lead.leadType, autoDetectableSignalKeys(lead));
  const qualificationStatus = qualificationStatusForScore(score);
  await leadsRepo.updateGrowthLeadScoring(db, leadId, { leadScore: score, scoreReason: reasons, qualificationStatus });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_scored",
    targetType: "growth_lead",
    targetId: leadId,
    details: { score, qualificationStatus, automatic: true },
  });

  // Found during Shadow-mode diagnosis (see
  // docs/decisions/0047-growth-engine-phase-2-providers.md's follow-up
  // note): nothing anywhere else in the codebase ever enqueued a
  // `verify_email` job, so email verification could never run
  // automatically for ANY lead, regardless of source. This is the one
  // natural point to do it -- right after scoring, once enrichment has
  // had its one chance to add a contact -- and only when there's
  // actually an address to verify. `enqueueGrowthJobIfAbsent` (the same
  // dedup-recurring-job guard `build_campaign_queue`/`discover_leads`
  // already use) keeps this idempotent if a lead is ever re-processed.
  if (lead.primaryNormalizedEmail) {
    await enqueueGrowthJobIfAbsent(db, { jobType: "verify_email", targetType: "lead", targetId: leadId });
  }
}

/** Admin re-score with explicitly chosen signal keys — lets Kyle apply judgment-based signals (product fit, niche relevance, etc.) that cannot be auto-detected. */
export async function scoreGrowthLeadAdmin(db: Queryable, session: AuthSession, leadId: string, signalKeys: string[]): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) throw new Error(`Lead "${leadId}" not found.`);
  const { score, reasons } = computeGrowthLeadScore(lead.leadType, signalKeys);
  const qualificationStatus = qualificationStatusForScore(score);
  const updated = await leadsRepo.updateGrowthLeadScoring(db, leadId, { leadScore: score, scoreReason: reasons, qualificationStatus });
  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_scored",
    actorUserId: session.userId,
    targetType: "growth_lead",
    targetId: leadId,
    details: { score, qualificationStatus, automatic: false },
  });
  return updated!;
}

export async function rejectGrowthLeadAdmin(db: Queryable, session: AuthSession, leadId: string, reason: string): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const updated = await leadsRepo.updateGrowthLeadScoring(db, leadId, {
    leadScore: 0,
    scoreReason: [],
    qualificationStatus: "rejected",
    qualificationReason: reason,
  });
  if (!updated) throw new Error(`Lead "${leadId}" not found.`);
  await leadsRepo.setGrowthLeadStatus(db, leadId, "rejected");
  return updated;
}

/**
 * The one supported way to intentionally re-research a lead — never
 * automatic, never batched by itself, and never a shortcut to a chosen
 * score. Admin-gated and requires a deliberate, per-lead action (see
 * `AdminGrowthLeadDetailPage`'s "Re-research website" button) — exactly
 * the kind of explicit act
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md's
 * "do not repeatedly fetch/research unchanged leads unnecessarily" note
 * anticipated as the one legitimate exception to the one-shot guard.
 *
 * Does three things, in order, all through existing real
 * repository/service functions:
 *  1. `invalidateGrowthLeadResearch` clears the stale/broken research
 *     record (and any automated personalization facts it produced) —
 *     the actual "make `researchGrowthLeadWebsite`'s one-shot guard run
 *     again" step.
 *  2. Resets `qualificationStatus` back to `unscored`. This is NOT
 *     setting a new score or qualification outcome — it is the required
 *     precondition for `autoQualifyGrowthLead` to do anything at all
 *     (it no-ops unless `qualificationStatus === "unscored"`), so the
 *     REAL deterministic scorer recomputes the real outcome from
 *     scratch once fresh research lands. The lead is never left
 *     without a score for longer than it takes the next `qualify_lead`
 *     sweep to run.
 *  3. Enqueues a `qualify_lead` job via the same
 *     `enqueueGrowthJobIfAbsent` dedup guard every other recurring job
 *     uses — idempotent (calling this twice before the job runs just
 *     finds the first job still pending/claimed and does not duplicate
 *     it) and retry-safe (the normal job lease/retry mechanics apply,
 *     nothing bespoke).
 *
 * The actual re-fetch and re-classification happen asynchronously,
 * through the normal job queue — never synchronously inside this
 * action — so this stays fast and never blocks on a live website/AI
 * call from an admin click.
 */
export async function refreshGrowthLeadResearchAdmin(db: Queryable, session: AuthSession, leadId: string): Promise<GrowthLead> {
  await requireAdmin(db, session);
  const lead = await leadsRepo.getGrowthLeadById(db, leadId);
  if (!lead) throw new Error(`Lead "${leadId}" not found.`);

  await invalidateGrowthLeadResearch(db, leadId);
  const updated = await leadsRepo.updateGrowthLeadScoring(db, leadId, { leadScore: 0, scoreReason: [], qualificationStatus: "unscored" });
  await enqueueGrowthJobIfAbsent(db, { jobType: "qualify_lead", targetType: "lead", targetId: leadId });

  await auditRepo.recordGrowthAuditLogEntry(db, {
    eventType: "lead_research_refresh_requested",
    actorUserId: session.userId,
    targetType: "growth_lead",
    targetId: leadId,
    details: { previousQualificationStatus: lead.qualificationStatus, previousLeadScore: lead.leadScore },
  });
  return updated!;
}
