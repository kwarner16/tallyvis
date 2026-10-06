import Link from "next/link";
import type { ReactNode } from "react";
import { requireAdminContext } from "@/lib/adminSession";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md). `/admin/growth/*`
 * sits behind the SAME `requireAdminContext()` gate the parent
 * `/admin/layout.tsx` already applies — this nested layout just adds a
 * sub-nav strip across the Growth Engine's many sections. Every
 * `services/growth*.ts` admin function ALSO independently re-checks
 * admin access (defense-in-depth, same as every other admin feature).
 */

const SUB_NAV = [
  { label: "Overview", href: "/admin/growth" },
  { label: "Leads", href: "/admin/growth/leads" },
  { label: "Campaigns", href: "/admin/growth/campaigns" },
  { label: "Queue", href: "/admin/growth/queue" },
  { label: "Replies", href: "/admin/growth/replies" },
  { label: "Senders", href: "/admin/growth/senders" },
  { label: "Suppression", href: "/admin/growth/suppression" },
  { label: "Deliverability", href: "/admin/growth/deliverability" },
  { label: "Analytics", href: "/admin/growth/analytics" },
  { label: "Settings", href: "/admin/growth/settings" },
];

export default async function AdminGrowthLayout({ children }: { children: ReactNode }) {
  await requireAdminContext();

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Growth Engine" className="flex flex-wrap gap-1 border-b border-line pb-2">
        {SUB_NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-paper-alt hover:text-ink"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
