import Link from "next/link";
import { requireAdminContext } from "@/lib/adminSession";
import { LeadImportClient } from "@/components/admin/growth/LeadImportClient";

export default async function AdminGrowthLeadsImportPage() {
  await requireAdminContext();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/growth/leads" className="text-xs font-medium text-ink-faint hover:text-ink-soft">
          ← Leads
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Import leads</h1>
        <p className="text-ink-soft">
          Paste a list — Company Name, Contact Name, Email, Phone, Website, City, State, Source. Importing never automatically
          contacts anyone; every imported lead starts in &ldquo;Discovered&rdquo; and must still pass qualification.
        </p>
      </div>
      <LeadImportClient />
    </div>
  );
}
