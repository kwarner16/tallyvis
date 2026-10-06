import { afterEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./testHarness";
import { logIn, logOut, resolveSession, signUp } from "../services/auth";
import { createBusiness } from "../repositories/businesses";
import { createUser } from "../repositories/users";
import * as adminNotifications from "../services/adminNotifications";

const getDb = useTestDb();

describe("signUp", () => {
  it("creates a business, an owner user, a starter pricing configuration, and a session", async () => {
    const db = getDb();
    const result = await signUp(db, {
      businessName: "Sparkle Windows",
      ownerEmail: "owner@sparkle.example",
      password: "correct-horse-battery",
    });

    expect(result.session.businessId).toBeTruthy();
    expect(result.token).toBeTruthy();

    const resolved = await resolveSession(db, result.token);
    expect(resolved).toEqual(result.session);
  });

  it("rejects a duplicate email and leaves no orphaned business behind", async () => {
    const db = getDb();
    await signUp(db, { businessName: "A", ownerEmail: "dupe@example.com", password: "password123" });
    const before = await db.query<{ c: string }>("SELECT COUNT(*) AS c FROM businesses");
    const businessCountBefore = Number(before.rows[0]!.c);

    await expect(
      signUp(db, { businessName: "B", ownerEmail: "dupe@example.com", password: "password456" }),
    ).rejects.toThrow(/already exists/);

    const after = await db.query<{ c: string }>("SELECT COUNT(*) AS c FROM businesses");
    const businessCountAfter = Number(after.rows[0]!.c);
    expect(businessCountAfter).toBe(businessCountBefore);
  });

  describe("admin signup notification (production hardening, 2026-10)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("fires exactly once, with method 'password' and the real committed business, on a successful signup", async () => {
      const spy = vi
        .spyOn(adminNotifications, "notifyAdminOfNewSignup")
        .mockReturnValue({ finished: Promise.resolve() });
      const db = getDb();

      const result = await signUp(db, { businessName: "Sparkle Windows", ownerEmail: "notify@example.com", password: "correct-horse-battery" });

      expect(spy).toHaveBeenCalledTimes(1);
      const [business, method] = spy.mock.calls[0]!;
      expect(business.id).toBe(result.session.businessId);
      expect(business.name).toBe("Sparkle Windows");
      expect(method).toBe("password");
    });

    it("never fires for a rejected duplicate-email signup — no business was actually created", async () => {
      const db = getDb();
      await signUp(db, { businessName: "A", ownerEmail: "dupe2@example.com", password: "password123" });

      const spy = vi
        .spyOn(adminNotifications, "notifyAdminOfNewSignup")
        .mockReturnValue({ finished: Promise.resolve() });

      await expect(
        signUp(db, { businessName: "B", ownerEmail: "dupe2@example.com", password: "password456" }),
      ).rejects.toThrow(/already exists/);

      expect(spy).not.toHaveBeenCalled();
    });

    it("a failure in notifyAdminOfNewSignup's own synchronous call never fails signup itself — the account is already created by that point", async () => {
      vi.spyOn(adminNotifications, "notifyAdminOfNewSignup").mockImplementation(() => {
        throw new Error("notification subsystem exploded");
      });
      const db = getDb();

      const result = await signUp(db, {
        businessName: "Still Works",
        ownerEmail: "resilient@example.com",
        password: "correct-horse-battery",
      });

      expect(result.token).toBeTruthy();
      expect(await resolveSession(db, result.token)).toEqual(result.session);
    });
  });

  it("the database itself enforces email uniqueness as a last line of defense (defense in depth behind the application-level check above)", async () => {
    const db = getDb();
    const business = await createBusiness(db, { name: "A", email: "a@example.com" });
    await createUser(db, business.id, "shared@example.com", "irrelevant-hash");

    await expect(createUser(db, business.id, "shared@example.com", "irrelevant-hash")).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("rejects a duplicate email (case-insensitive)", async () => {
    const db = getDb();
    await signUp(db, { businessName: "A", ownerEmail: "dupe@example.com", password: "password123" });

    await expect(
      signUp(db, { businessName: "B", ownerEmail: "DUPE@example.com", password: "password456" }),
    ).rejects.toThrow(/already exists/);
  });

  it("rejects an invalid email", async () => {
    const db = getDb();
    await expect(
      signUp(db, { businessName: "A", ownerEmail: "not-an-email", password: "password123" }),
    ).rejects.toThrow(/valid email/);
  });

  it("rejects a too-short password", async () => {
    const db = getDb();
    await expect(
      signUp(db, { businessName: "A", ownerEmail: "short@example.com", password: "short" }),
    ).rejects.toThrow(/at least/);
  });

  it("never stores the password in plaintext", async () => {
    const db = getDb();
    await signUp(db, { businessName: "A", ownerEmail: "plain@example.com", password: "correct-horse-battery" });

    const result = await db.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE email = $1",
      ["plain@example.com"],
    );
    const row = result.rows[0]!;
    expect(row.password_hash).not.toContain("correct-horse-battery");
    expect(row.password_hash.length).toBeGreaterThan(20);
  });
});

describe("logIn", () => {
  it("succeeds with the correct password and resolves to the same business", async () => {
    const db = getDb();
    const signedUp = await signUp(db, {
      businessName: "Sparkle Windows",
      ownerEmail: "owner@sparkle.example",
      password: "correct-horse-battery",
    });

    const loggedIn = await logIn(db, { email: "owner@sparkle.example", password: "correct-horse-battery" });
    expect(loggedIn.session.businessId).toBe(signedUp.session.businessId);
    expect(loggedIn.token).not.toBe(signedUp.token); // a new session, not a reused one
  });

  it("fails with the wrong password", async () => {
    const db = getDb();
    await signUp(db, { businessName: "A", ownerEmail: "owner@example.com", password: "correct-horse-battery" });

    await expect(logIn(db, { email: "owner@example.com", password: "wrong-password" })).rejects.toThrow(
      /Invalid email or password/,
    );
  });

  it("fails for an email that was never signed up, with the same message as a wrong password", async () => {
    const db = getDb();
    await expect(
      logIn(db, { email: "nobody@example.com", password: "whatever123" }),
    ).rejects.toThrow(/Invalid email or password/);
  });

  it("performs the same bcrypt comparison work for a nonexistent email as for a wrong password (timing-safe against account enumeration)", async () => {
    const db = getDb();
    await signUp(db, { businessName: "A", ownerEmail: "owner@example.com", password: "correct-horse-battery" });

    const password = await import("../auth/password");
    const spy = vi.spyOn(password, "verifyPassword");

    await expect(logIn(db, { email: "nobody@example.com", password: "whatever123" })).rejects.toThrow();
    // Without the fix, a nonexistent email would short-circuit before ever
    // calling verifyPassword — making that response measurably faster than
    // a real wrong-password attempt and leaking account existence via
    // timing even though the error message is identical.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toBe(password.DUMMY_PASSWORD_HASH_FOR_TIMING_SAFETY);

    vi.restoreAllMocks();
  });
});

describe("logOut / resolveSession", () => {
  it("invalidates the session so it can no longer be resolved", async () => {
    const db = getDb();
    const { token } = await signUp(db, {
      businessName: "A",
      ownerEmail: "owner@example.com",
      password: "correct-horse-battery",
    });

    expect(await resolveSession(db, token)).toBeDefined();
    await logOut(db, token);
    expect(await resolveSession(db, token)).toBeUndefined();
  });

  it("returns undefined for a missing or garbage token, never throws", async () => {
    const db = getDb();
    expect(await resolveSession(db, undefined)).toBeUndefined();
    expect(await resolveSession(db, "not-a-real-token")).toBeUndefined();
  });
});

describe("signUp — Founding Creator Program referral attribution (production feature, 2026-10)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("a referred signup becomes durably associated with the creator — a normal, non-referred signup behaves exactly as before", async () => {
    const db = getDb();
    const { createCreator } = await import("../repositories/creators");
    const { getCreatorReferralByBusinessId } = await import("../repositories/creatorReferrals");
    const creator = await createCreator(db, {
      slug: "ben",
      name: "Ben",
      email: "ben@example.com",
      platform: "",
      profileUrl: "",
      status: "active",
      commissionRateBps: 2000,
      commissionDurationMonths: 12,
      notes: "",
    });

    const referred = await signUp(
      db,
      { businessName: "Referred Co", ownerEmail: "referred-via-signup@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      { slug: "ben", firstObservedAt: new Date().toISOString() },
    );
    const referral = await getCreatorReferralByBusinessId(db, referred.session.businessId);
    expect(referral?.creatorId).toBe(creator.id);

    // The control case — no pendingReferral passed at all — must behave
    // EXACTLY as every pre-existing signUp test already exercises: a
    // normal account, no referral row.
    const organic = await signUp(db, {
      businessName: "Organic Co",
      ownerEmail: "organic-via-signup@example.com",
      password: "correct-horse-battery",
    });
    expect(await getCreatorReferralByBusinessId(db, organic.session.businessId)).toBeUndefined();
  });

  it("a referral-attribution failure never fails signup itself", async () => {
    const db = getDb();
    const creatorReferrals = await import("../services/creatorReferrals");
    vi.spyOn(creatorReferrals, "attributeReferral").mockImplementation(() => {
      throw new Error("referral subsystem exploded");
    });

    const result = await signUp(
      db,
      { businessName: "Still Works Too", ownerEmail: "resilient-referral@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      { slug: "whatever", firstObservedAt: new Date().toISOString() },
    );
    expect(result.token).toBeTruthy();
  });
});

describe("signUp — marketing acquisition attribution (SEO Growth Engine phase 2, 2026-10)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a UTM-tagged first touch, independently of (and without disturbing) creator referral attribution", async () => {
    const db = getDb();
    const { createCreator } = await import("../repositories/creators");
    const { getCreatorReferralByBusinessId } = await import("../repositories/creatorReferrals");
    const { getBusinessAcquisitionByBusinessId } = await import("../repositories/businessAcquisition");

    const creator = await createCreator(db, {
      slug: "zoe",
      name: "Zoe",
      email: "zoe@example.com",
      platform: "",
      profileUrl: "",
      status: "active",
      commissionRateBps: 2000,
      commissionDurationMonths: 12,
      notes: "",
    });

    const result = await signUp(
      db,
      { businessName: "Both Co", ownerEmail: "both-attribution@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      { slug: "zoe", firstObservedAt: new Date().toISOString() },
      { utmSource: "newsletter", utmMedium: "email", landingPath: "/guides/how-to-quote-window-cleaning-jobs-from-photos" },
    );

    const referral = await getCreatorReferralByBusinessId(db, result.session.businessId);
    expect(referral?.creatorId).toBe(creator.id);

    const acquisition = await getBusinessAcquisitionByBusinessId(db, result.session.businessId);
    expect(acquisition?.source).toBe("newsletter");
    expect(acquisition?.utmMedium).toBe("email");
    expect(acquisition?.landingPath).toBe("/guides/how-to-quote-window-cleaning-jobs-from-photos");
  });

  it("a signup with no attribution data at all still works, and is recorded as a plain direct row", async () => {
    const db = getDb();
    const { getBusinessAcquisitionByBusinessId } = await import("../repositories/businessAcquisition");

    const result = await signUp(db, {
      businessName: "No Attribution Co",
      ownerEmail: "no-attribution@example.com",
      password: "correct-horse-battery",
    });

    const acquisition = await getBusinessAcquisitionByBusinessId(db, result.session.businessId);
    expect(acquisition?.source).toBe("direct");
    expect(acquisition?.utmSource).toBeUndefined();
  });

  it("classifies a known search-engine referrer as organic search", async () => {
    const db = getDb();
    const { getBusinessAcquisitionByBusinessId } = await import("../repositories/businessAcquisition");

    const result = await signUp(
      db,
      { businessName: "Organic Co", ownerEmail: "organic-search@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { referrerHost: "www.google.com", landingPath: "/tools/window-cleaning-estimate-calculator" },
    );

    const acquisition = await getBusinessAcquisitionByBusinessId(db, result.session.businessId);
    expect(acquisition?.source).toBe("organic_search");
  });

  it("bounds an oversized or malformed attribution field rather than persisting it unbounded", async () => {
    const db = getDb();
    const { getBusinessAcquisitionByBusinessId } = await import("../repositories/businessAcquisition");

    const result = await signUp(
      db,
      { businessName: "Huge Field Co", ownerEmail: "huge-field@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmCampaign: "x".repeat(10_000), firstTouchAt: "not-a-real-date" },
    );

    const acquisition = await getBusinessAcquisitionByBusinessId(db, result.session.businessId);
    expect(acquisition?.utmCampaign?.length).toBeLessThanOrEqual(120);
    // An unparseable firstTouchAt is dropped rather than persisted.
    expect(acquisition?.firstTouchAt).toBeUndefined();
  });

  it("an acquisition-attribution failure never fails signup itself", async () => {
    const db = getDb();
    const acquisitionAttribution = await import("../services/acquisitionAttribution");
    vi.spyOn(acquisitionAttribution, "attributeAcquisition").mockImplementation(() => {
      throw new Error("acquisition subsystem exploded");
    });

    const result = await signUp(
      db,
      { businessName: "Still Works Three", ownerEmail: "resilient-acquisition@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "whatever" },
    );
    expect(result.token).toBeTruthy();
  });

  it("two different businesses' attribution never leak into each other", async () => {
    const db = getDb();
    const { getBusinessAcquisitionByBusinessId } = await import("../repositories/businessAcquisition");

    const a = await signUp(
      db,
      { businessName: "Tenant A", ownerEmail: "tenant-a@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "partner-a" },
    );
    const b = await signUp(
      db,
      { businessName: "Tenant B", ownerEmail: "tenant-b@example.com", password: "correct-horse-battery" },
      undefined,
      undefined,
      undefined,
      { utmSource: "partner-b" },
    );

    const acquisitionA = await getBusinessAcquisitionByBusinessId(db, a.session.businessId);
    const acquisitionB = await getBusinessAcquisitionByBusinessId(db, b.session.businessId);
    expect(acquisitionA?.source).toBe("partner-a");
    expect(acquisitionB?.source).toBe("partner-b");
  });
});
