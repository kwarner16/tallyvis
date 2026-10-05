import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import {
  getDashboardTourStatus as getDashboardTourStatusRepo,
  setDashboardTourStatus as setDashboardTourStatusRepo,
  type DashboardTourStatus,
} from "../repositories/users";

export type { DashboardTourStatus };

/**
 * First-time dashboard tour (pre-launch UX pass — see migration 0019).
 * Scoped to the signed-in user, never a client-supplied id, like every
 * other function in this package.
 */
export async function getDashboardTourStatus(db: Queryable, session: AuthSession): Promise<DashboardTourStatus> {
  return getDashboardTourStatusRepo(db, session.userId);
}

/** Called only when the business owner explicitly dismisses the welcome prompt or the in-progress tour — never merely because the tour was offered. */
export async function skipDashboardTour(db: Queryable, session: AuthSession): Promise<void> {
  await setDashboardTourStatusRepo(db, session.userId, "skipped");
}

/** Called only when the business owner reaches the tour's final "Finish" step — never for an in-progress or abandoned tour. */
export async function completeDashboardTour(db: Queryable, session: AuthSession): Promise<void> {
  await setDashboardTourStatusRepo(db, session.userId, "completed");
}
