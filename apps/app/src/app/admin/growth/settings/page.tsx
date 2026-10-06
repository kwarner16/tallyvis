import { getGrowthSettingsAdmin, getGrowthComplianceSettingsAdmin } from "@tallyvis/api";
import { GROWTH_ROLLOUT_MODES } from "@tallyvis/config";
import { requireAdminContext } from "@/lib/adminSession";
import { KillSwitchPanel } from "@/components/admin/growth/KillSwitchPanel";
import { GlobalRolloutModeForm } from "@/components/admin/growth/GlobalRolloutModeForm";
import { ComplianceSettingsForm } from "@/components/admin/growth/ComplianceSettingsForm";
import { PlanningSettingsForm } from "@/components/admin/growth/PlanningSettingsForm";

export default async function AdminGrowthSettingsPage() {
  const { db, session } = await requireAdminContext();
  const [settings, compliance] = await Promise.all([getGrowthSettingsAdmin(db, session), getGrowthComplianceSettingsAdmin(db, session)]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Settings</h1>
      </div>

      <section className="rounded-2xl border border-red-300 bg-red-50 p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-red-800">Global kill switch</h2>
        <KillSwitchPanel enabled={settings.killSwitchEnabled} reason={settings.killSwitchReason} />
      </section>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">Global rollout mode</h2>
        <p className="mb-3 text-sm text-ink-soft">Persisted in the database, never derived from an environment variable or deploy. Defaults to Shadow.</p>
        <GlobalRolloutModeForm currentMode={settings.rolloutMode} modes={GROWTH_ROLLOUT_MODES} />
      </section>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">Compliance mailing address</h2>
        <p className="mb-3 text-sm text-ink-soft">A campaign cannot be activated while this is unconfigured.</p>
        <ComplianceSettingsForm compliance={compliance} />
      </section>

      <section className="rounded-2xl border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">Planning &amp; thresholds</h2>
        <PlanningSettingsForm settings={settings} />
      </section>
    </div>
  );
}
