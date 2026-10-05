"use server";

import { completeDashboardTour, skipDashboardTour } from "@tallyvis/api";
import { requireContext } from "./session";
import type { ActionResult } from "./actionResult";

/**
 * First-time dashboard tour (pre-launch UX pass — see migration 0019 and
 * DashboardTourProvider). Both actions re-derive the caller from the
 * session, never a client-supplied id, like every other action in this
 * app. Neither action is called merely because the welcome prompt or a
 * tour step was shown — only on an explicit "Skip tour" / close, or on
 * reaching the tour's final "Finish" step.
 */

export async function skipDashboardTourAction(): Promise<ActionResult<null>> {
  const { db, session } = await requireContext();
  try {
    await skipDashboardTour(db, session);
    return { ok: true, data: null };
  } catch {
    // Best-effort persistence — the tour still closes client-side even if
    // this write fails, since the one real cost of losing it is that the
    // welcome prompt might reappear next time, never that the user gets
    // stuck.
    return { ok: false, message: "Could not save tour progress." };
  }
}

export async function completeDashboardTourAction(): Promise<ActionResult<null>> {
  const { db, session } = await requireContext();
  try {
    await completeDashboardTour(db, session);
    return { ok: true, data: null };
  } catch {
    return { ok: false, message: "Could not save tour progress." };
  }
}
