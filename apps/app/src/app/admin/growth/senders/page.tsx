import { listGrowthSendingAccountsAdmin, getLatestGrowthDeliverabilityCheckAdmin, getGrowthGmailConnectionAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { CreateSendingAccountForm } from "@/components/admin/growth/CreateSendingAccountForm";
import { SendingAccountRow } from "@/components/admin/growth/SendingAccountRow";
import { RecordDeliverabilityCheckForm } from "@/components/admin/growth/RecordDeliverabilityCheckForm";
import { GmailConnectionPanel } from "@/components/admin/growth/GmailConnectionPanel";

export default async function AdminGrowthSendersPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const { db, session } = await requireAdminContext();
  const { connected, error } = await searchParams;
  const accounts = await listGrowthSendingAccountsAdmin(db, session);
  const checks = await Promise.all(accounts.map((a) => getLatestGrowthDeliverabilityCheckAdmin(db, session, a.id)));
  const connections = await Promise.all(accounts.map((a) => getGrowthGmailConnectionAdmin(db, session, a.id)));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Sending Accounts</h1>
        <p className="text-ink-soft">
          Deliberately separate from TallyVis&apos;s own transactional email identity — never shares a domain with it. Connect a
          sending account&apos;s own Google Workspace/Gmail inbox below before it can send for real; until then (or with
          GROWTH_OUTBOUND_PROVIDER left as &ldquo;dev&rdquo;), sends go to the console log only.
        </p>
        {connected ? <p className="text-sm font-medium text-green-700">Connected {connected}.</p> : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </div>

      <CreateSendingAccountForm />

      {accounts.length === 0 ? (
        <EmptyState heading="No sending accounts yet." />
      ) : (
        <div className="flex flex-col gap-4">
          {accounts.map((account, i) => (
            <div key={account.id} className="rounded-2xl border border-line bg-paper p-5">
              <SendingAccountRow account={account} />
              <div className="mt-4 border-t border-line pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Gmail connection</p>
                <GmailConnectionPanel sendingAccountId={account.id} connection={connections[i]} />
              </div>
              <div className="mt-4 border-t border-line pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                  Latest deliverability check: {checks[i] ? `SPF ${checks[i]!.spfStatus} / DKIM ${checks[i]!.dkimStatus} / DMARC ${checks[i]!.dmarcStatus}` : "none recorded"}
                </p>
                <RecordDeliverabilityCheckForm sendingAccountId={account.id} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
