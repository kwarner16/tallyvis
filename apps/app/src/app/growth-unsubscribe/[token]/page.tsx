import { getDb, handleGrowthUnsubscribeToken } from "@tallyvis/api";

/**
 * Autonomous Growth Engine, Phase 1 — the public, non-admin unsubscribe
 * link every outbound campaign email carries (see
 * docs/decisions/0046-autonomous-growth-engine.md, spec section 17).
 * Deliberately a plain Server Component, not a form: visiting the link
 * IS the unsubscribe action, and it is idempotent — visiting it again
 * is a harmless no-op, never an error, and never re-enables contact.
 * No authentication is involved; possession of the token (embedded only
 * in that one email) is the entire access credential, resolved
 * server-side by hash comparison.
 */
export const dynamic = "force-dynamic";

export default async function GrowthUnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = getDb();

  let message: string;
  try {
    const result = await handleGrowthUnsubscribeToken(db, token);
    message = result.alreadyUnsubscribed
      ? "You were already unsubscribed — you will not receive further emails from us."
      : "You have been unsubscribed. You will not receive further emails from us.";
  } catch {
    message = "This unsubscribe link is invalid or has expired. If you are still receiving unwanted email, please reply and let us know.";
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-alt px-4">
      <div className="max-w-md rounded-2xl border border-line bg-paper p-8 text-center">
        <h1 className="text-xl font-semibold text-ink">TallyVis</h1>
        <p className="mt-4 text-sm text-ink-soft">{message}</p>
      </div>
    </div>
  );
}
