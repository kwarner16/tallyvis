import { parseTabularImport, type TabularImportConfig } from "./tabularImportParsing";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). Thin wrapper around
 * the shared tokenizer (`tabularImportParsing.ts`) — reused verbatim
 * rather than rebuilt, same as the Sales Call Tracker/Creator Outreach
 * Tracker already do. Pure, no DB access.
 */

export type GrowthLeadImportField =
  | "companyName"
  | "contactName"
  | "firstName"
  | "lastName"
  | "title"
  | "email"
  | "website"
  | "phone"
  | "city"
  | "state"
  | "country"
  | "industry"
  | "source";

const HEADER_ALIASES: Record<string, GrowthLeadImportField> = {
  company: "companyName",
  "company name": "companyName",
  business: "companyName",
  "business name": "companyName",
  contact: "contactName",
  "contact name": "contactName",
  owner: "contactName",
  "first name": "firstName",
  "last name": "lastName",
  title: "title",
  email: "email",
  "email address": "email",
  website: "website",
  url: "website",
  phone: "phone",
  "phone number": "phone",
  city: "city",
  state: "state",
  country: "country",
  industry: "industry",
  source: "source",
};

const DEFAULT_COLUMN_ORDER: GrowthLeadImportField[] = [
  "companyName",
  "contactName",
  "email",
  "phone",
  "website",
  "city",
  "state",
  "source",
];

const CONFIG: TabularImportConfig<GrowthLeadImportField> = { headerAliases: HEADER_ALIASES, defaultColumnOrder: DEFAULT_COLUMN_ORDER };

export interface ParsedGrowthLeadImportRow {
  lineNumber: number;
  raw: string;
  companyName: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  title?: string;
  email?: string;
  website?: string;
  phone?: string;
  city?: string;
  state?: string;
  country?: string;
  industry?: string;
  source?: string;
  errors: string[];
}

export function parseGrowthLeadImportText(raw: string): ParsedGrowthLeadImportRow[] {
  return parseTabularImport(raw, CONFIG).map((row) => {
    const companyName = row.fields.companyName?.trim() ?? "";
    const errors: string[] = [];
    if (!companyName) errors.push("Missing company/contact name.");
    return {
      lineNumber: row.lineNumber,
      raw: row.raw,
      companyName,
      contactName: row.fields.contactName?.trim() || undefined,
      firstName: row.fields.firstName?.trim() || undefined,
      lastName: row.fields.lastName?.trim() || undefined,
      title: row.fields.title?.trim() || undefined,
      email: row.fields.email?.trim() || undefined,
      website: row.fields.website?.trim() || undefined,
      phone: row.fields.phone?.trim() || undefined,
      city: row.fields.city?.trim() || undefined,
      state: row.fields.state?.trim() || undefined,
      country: row.fields.country?.trim() || undefined,
      industry: row.fields.industry?.trim() || undefined,
      source: row.fields.source?.trim() || undefined,
      errors,
    };
  });
}
