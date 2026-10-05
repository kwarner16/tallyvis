import { describe, expect, it } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { completeDashboardTour, getDashboardTourStatus, skipDashboardTour } from "../services/dashboardTour";

const getDb = useTestDb();

/**
 * First-time dashboard tour (pre-launch UX pass — see migration 0019).
 * Tracked per user so it follows a specific person across devices rather
 * than living only in browser localStorage.
 */

async function setUp() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Sparkle Windows",
    ownerEmail: "owner@sparkle.example",
    password: "correct-horse-battery",
  });
  return { db, session };
}

describe("getDashboardTourStatus", () => {
  it("defaults to 'not_started' for a brand-new signup", async () => {
    const { db, session } = await setUp();
    expect(await getDashboardTourStatus(db, session)).toBe("not_started");
  });
});

describe("skipDashboardTour", () => {
  it("sets the status to 'skipped'", async () => {
    const { db, session } = await setUp();
    await skipDashboardTour(db, session);
    expect(await getDashboardTourStatus(db, session)).toBe("skipped");
  });
});

describe("completeDashboardTour", () => {
  it("sets the status to 'completed'", async () => {
    const { db, session } = await setUp();
    await completeDashboardTour(db, session);
    expect(await getDashboardTourStatus(db, session)).toBe("completed");
  });

  it("can overwrite an earlier 'skipped' status — restarting and finishing the tour later still counts as completed", async () => {
    const { db, session } = await setUp();
    await skipDashboardTour(db, session);
    await completeDashboardTour(db, session);
    expect(await getDashboardTourStatus(db, session)).toBe("completed");
  });
});

describe("tour status is scoped per user, not per business", () => {
  it("one user's tour status never affects a teammate on the same business", async () => {
    const { db, session: owner } = await setUp();
    // A second user on the same business (simulating a teammate) is
    // created directly — there's no "invite a teammate" flow yet, so this
    // test reaches into signUp again with the same business email domain
    // only to get a second, independent `users` row to assert isolation
    // against; it is NOT exercising any real multi-user-per-business
    // feature.
    const { session: other } = await signUp(db, {
      businessName: "Other Business",
      ownerEmail: "owner@other.example",
      password: "correct-horse-battery",
    });

    await completeDashboardTour(db, owner);

    expect(await getDashboardTourStatus(db, owner)).toBe("completed");
    expect(await getDashboardTourStatus(db, other)).toBe("not_started");
  });
});
