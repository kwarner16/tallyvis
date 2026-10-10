import { resolveTxt } from "node:dns/promises";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md, spec section
 * 7 — "Authentication readiness"). A genuinely live, read-only DNS
 * check — SPF (a TXT record on the domain itself starting with
 * "v=spf1") and DMARC (a TXT record on `_dmarc.<domain>`) are both
 * reliably checkable this way. DKIM is NOT reliably checkable
 * generically — Google Workspace lets an admin choose any DKIM
 * selector, so this only ever checks the common DEFAULT selector
 * (`google._domainkey.<domain>`) and labels the result accordingly;
 * confirm your actual selector in Google Admin Console if you've
 * customized it.
 *
 * This is informational only — it does NOT write to
 * `growth_deliverability_checks` (the admin-RECORDED table the
 * autonomous-rollout blocker function actually reads). An admin who
 * sees "found" here still has to explicitly record the check via the
 * Senders page, preserving Phase 1's "never auto-claim true" rule.
 */

export type GrowthDnsCheckStatus = "found" | "not_found" | "lookup_failed";

export interface GrowthDnsCheckResult {
  spf: GrowthDnsCheckStatus;
  dmarc: GrowthDnsCheckStatus;
  dkimDefaultSelector: GrowthDnsCheckStatus;
}

async function checkTxtRecord(hostname: string, prefix: string): Promise<GrowthDnsCheckStatus> {
  try {
    const records = await resolveTxt(hostname);
    const flattened = records.map((parts) => parts.join(""));
    return flattened.some((record) => record.toLowerCase().startsWith(prefix.toLowerCase())) ? "found" : "not_found";
  } catch {
    return "lookup_failed"; // NXDOMAIN/no TXT records/timeout -- never claim "not_found" when we genuinely couldn't check.
  }
}

export async function checkGrowthSendingDomainDns(domain: string): Promise<GrowthDnsCheckResult> {
  const [spf, dmarc, dkimDefaultSelector] = await Promise.all([
    checkTxtRecord(domain, "v=spf1"),
    checkTxtRecord(`_dmarc.${domain}`, "v=dmarc1"),
    checkTxtRecord(`google._domainkey.${domain}`, "v=dkim1"),
  ]);
  return { spf, dmarc, dkimDefaultSelector };
}
