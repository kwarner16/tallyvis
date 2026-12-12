import { getActiveConfiguration, getCurrentBusiness, getOnboardingStatus } from "@tallyvis/api";
import { requireContext } from "@/lib/session";
import { OnboardingWizard } from "@/components/dashboard/OnboardingWizard";
import { APP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 4 (2026-12) — the self-service setup wizard
 * (business info → industry → pricing → estimator customization →
 * publish). Deliberately a SEPARATE route from `/dashboard/onboarding`
 * (Phase 14/3's plan-selection page, unchanged — a business already has
 * full trial access the moment it signs up, so choosing a plan stays its
 * own, optional, later action). Everything this page needs is loaded
 * once, server-side, from the real session — the wizard itself is a
 * client component only for step navigation and form state, never for
 * deciding what data to trust.
 */
export default async function SetupPage() {
  const { db, session } = await requireContext();
  const [business, configuration, status] = await Promise.all([
    getCurrentBusiness(db, session),
    getActiveConfiguration(db, session),
    getOnboardingStatus(db, session),
  ]);

  return <OnboardingWizard business={business} configuration={configuration} status={status} appOrigin={APP_URL} />;
}
