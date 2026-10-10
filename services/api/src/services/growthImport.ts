import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isGrowthLeadType } from "@tallyvis/config";
import { isAdminSession } from "./auth";
import { parseGrowthLeadImportText, type ParsedGrowthLeadImportRow } from "./growthImportParsing";
import * as leadsRepo from "../repositories/growthLeads";
import type { GrowthLead } from "../repositories/growthLeads";
import { addGrowthLeadContact, normalizeGrowthEmail } from "./growthLeadContacts";
import { enqueueGrowthJob } from "./growthJobs";
import * as auditRepo from "../repositories/growthAuditLog";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0044-autonomous-growth-engine.md). CSV/paste lead
 * import — spec section 26. Discovery does NOT automatically mean
 * permission to send (section 3): every imported lead lands in
 * `discovered` status and must still pass qualification before it is
 * ever eligible for a campaign (enforced centrally in
 * `growthEligibility.ts`, not here).
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

export type GrowthLeadImportRowStatus = "new" | "duplicate" | "possible_duplicate" | "invalid";

export interface ClassifiedGrowthLeadImportRow extends ParsedGrowthLeadImportRow {
  normalizedEmail?: string;
  status: GrowthLeadImportRowStatus;
  existingLead?: GrowthLead;
}

export interface GrowthLeadImportClassification {
  rows: ClassifiedGrowthLeadImportRow[];
  counts: Record<GrowthLeadImportRowStatus, number>;
}

/** Shared by the read-only preview and the actual commit — the commit always re-derives classification from the raw text itself, never trusting what the browser previewed. */
async function classifyGrowthLeadImport(db: Queryable, rawText: string): Promise<GrowthLeadImportClassification> {
  const parsed = parseGrowthLeadImportText(rawText);
  const withNormalized = parsed.map((row) => ({ ...row, normalizedEmail: row.email ? normalizeGrowthEmail(row.email) : undefined }));

  const candidateEmails = withNormalized.map((r) => r.normalizedEmail).filter((e): e is string => Boolean(e));
  const existingByEmail = await leadsRepo.findGrowthLeadsByPrimaryNormalizedEmails(db, candidateEmails);
  const existingByEmailMap = new Map(existingByEmail.map((l) => [l.primaryNormalizedEmail!, l]));

  const candidateNames = withNormalized.map((r) => r.companyName).filter((n) => n.length > 0);
  const existingByName = await leadsRepo.findGrowthLeadsByCompanyNames(db, candidateNames);
  const existingByNameMap = new Map(existingByName.map((l) => [l.companyName!.toLowerCase(), l]));

  const seenEmails = new Set<string>();
  const rows: ClassifiedGrowthLeadImportRow[] = [];
  const counts: Record<GrowthLeadImportRowStatus, number> = { new: 0, duplicate: 0, possible_duplicate: 0, invalid: 0 };

  for (const row of withNormalized) {
    if (row.errors.length > 0) {
      rows.push({ ...row, status: "invalid" });
      counts.invalid += 1;
      continue;
    }
    if (row.email && !row.normalizedEmail) {
      rows.push({ ...row, status: "invalid", errors: ["Email address could not be recognized."] });
      counts.invalid += 1;
      continue;
    }
    const existingEmailMatch = row.normalizedEmail ? existingByEmailMap.get(row.normalizedEmail) : undefined;
    if (existingEmailMatch || (row.normalizedEmail && seenEmails.has(row.normalizedEmail))) {
      rows.push({ ...row, status: "duplicate", existingLead: existingEmailMatch });
      counts.duplicate += 1;
      continue;
    }
    const nameMatch = existingByNameMap.get(row.companyName.toLowerCase());
    if (nameMatch) {
      rows.push({ ...row, status: "possible_duplicate", existingLead: nameMatch });
      counts.possible_duplicate += 1;
      if (row.normalizedEmail) seenEmails.add(row.normalizedEmail);
      continue;
    }
    if (row.normalizedEmail) seenEmails.add(row.normalizedEmail);
    rows.push({ ...row, status: "new" });
    counts.new += 1;
  }

  return { rows, counts };
}

export async function previewGrowthLeadImportAdmin(db: Queryable, session: AuthSession, rawText: string): Promise<GrowthLeadImportClassification> {
  await requireAdmin(db, session);
  return classifyGrowthLeadImport(db, rawText);
}

export interface GrowthLeadImportResult extends GrowthLeadImportClassification {
  createdCount: number;
}

export async function commitGrowthLeadImportAdmin(db: Queryable, session: AuthSession, rawText: string, leadType: string, source: string): Promise<GrowthLeadImportResult> {
  await requireAdmin(db, session);
  if (!isGrowthLeadType(leadType)) throw new Error(`Unknown lead type "${leadType}".`);
  const classification = await classifyGrowthLeadImport(db, rawText);

  let createdCount = 0;
  for (const row of classification.rows) {
    if (row.status !== "new") continue;
    const lead = await db.transaction(async (tx) => {
      const created = await leadsRepo.createGrowthLead(tx, {
        leadType,
        companyName: row.companyName,
        contactName: row.contactName,
        firstName: row.firstName,
        lastName: row.lastName,
        title: row.title,
        website: row.website,
        phone: row.phone,
        city: row.city,
        state: row.state,
        country: row.country,
        industry: row.industry,
        source: row.source ?? source,
        discoveryMethod: "import",
      });
      if (row.email) {
        await addGrowthLeadContact(tx, { leadId: created.id, email: row.email, isPrimary: true, source: row.source ?? source });
      }
      await enqueueGrowthJob(tx, { jobType: "qualify_lead", targetType: "lead", targetId: created.id });
      return created;
    });
    createdCount += 1;
    await auditRepo.recordGrowthAuditLogEntry(db, {
      eventType: "lead_discovered",
      actorUserId: session.userId,
      targetType: "growth_lead",
      targetId: lead.id,
      details: { source: row.source ?? source, discoveryMethod: "import" },
    });
  }

  return { ...classification, createdCount };
}
