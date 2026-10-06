import Link from "next/link";
import {
  getAutonomousRolloutBlockers,
  getGrowthComplianceSettingsAdmin,
  listGrowthSendingAccountsAdmin,
  getLatestGrowthDeliverabilityCheckAdmin,
  getGrowthGmailConnectionAdmin,
  checkGrowthSendingDomainDns,
} from "@tallyvis/api";
import { buttonVariants } from "@tallyvis/ui";
import { requireAdminContext } from "@/lib/adminSession";

function domainOf(email: string): string {
  return email.split("@")[1] ?? email;
}

export default async function AdminGrowthDeliverabilityPage() {
  const { db, session } = await requireAdminContext();
  const [blockers, compliance, accounts] = await Promise.all([
    getAutonomousRolloutBlockers(db),
    getGrowthComplianceSettingsAdmin(db, session),
    listGrowthSendingAccountsAdmin(db, session),
  ]);
  const checks = await Promise.all(accounts.map((a) => getLatestGrowthDeliverabilityCheckAdmin(db, session, a.id)));
  const connections = await Promise.all(accounts.map((a) => getGrowthGmailConnectionAdmin(db, session, a.id)));
  const dnsResults = await Promise.all(accounts.map((a) => checkGrowthSendingDomainDns(domainOf(a.email))));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Deliverability</h1>
        <p className="text-ink-soft">
          Nothing here is auto-claimed true. The &ldquo;Autonomous rollout readiness&rdquo; panel below only ever trusts the
          admin-RECORDED SPF/DKIM/DMARC check on Senders — the live DNS lookup further down is informational, to help you confirm
          before recording it, never a substitute for recording it.
        </p>
      </div>

      <section className={`rounded-2xl border p-5 ${blockers.length === 0 ? "border-green-300 bg-green-50" : "border-amber-300 bg-amber-50"}`}>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">
          Autonomous rollout readiness ({blockers.length === 0 ? "ready" : `${blockers.length} blocker(s)`})
        </h2>
        {blockers.length === 0 ? (
          <p className="text-sm text-ink">All mandatory checks pass. The global rollout mode can be moved to Limited Autonomous/Normal from Settings.</p>
        ) : (
          <ul className="list-inside list-disc text-sm text-ink">
            {blockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">Compliance address</h2>
        {compliance.mailingAddressLine1 ? (
          <p className="text-sm text-ink">
            {compliance.mailingAddressLine1}, {compliance.city}, {compliance.state} {compliance.postalCode}, {compliance.country}
          </p>
        ) : (
          <p className="text-sm text-ink-soft">
            Not configured. <Link href="/admin/growth/settings" className={buttonVariants({ variant: "outline", className: "ml-2" })}>Configure in Settings</Link>
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Sending accounts</h2>
        {accounts.map((a, i) => (
          <div key={a.id} className="rounded-2xl border border-line bg-paper p-5 text-sm">
            <p className="font-semibold text-ink">
              {a.displayName} ({a.email})
            </p>
            <p className="text-ink-soft">
              {a.enabled && a.outboundEnabled ? "Enabled for outbound" : "Not outbound-enabled"} · reputation: {a.reputationStatus} ·
              auth: {a.authenticationStatus}
            </p>
            <p className="mt-1 text-ink-soft">
              Gmail connection: {connections[i] ? `connected as ${connections[i]!.connectedGoogleEmail}` : "not connected"}
            </p>
            <p className="mt-1 text-ink-soft">
              Recorded check: {checks[i] ? `SPF ${checks[i]!.spfStatus} / DKIM ${checks[i]!.dkimStatus} / DMARC ${checks[i]!.dmarcStatus}` : "none recorded yet"}
            </p>
            <p className="mt-1 text-ink-faint">
              Live DNS lookup for {domainOf(a.email)} (informational only): SPF {dnsResults[i]!.spf}, DMARC {dnsResults[i]!.dmarc}, DKIM
              (default Workspace selector only) {dnsResults[i]!.dkimDefaultSelector}.
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
