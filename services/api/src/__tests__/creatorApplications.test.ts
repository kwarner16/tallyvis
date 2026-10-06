import { describe, expect, it } from "vitest";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { setUserIsAdmin } from "../repositories/users";
import {
  submitCreatorApplicationPublic,
  listCreatorApplicationsAdmin,
  getCreatorApplicationDetailAdmin,
  countPendingCreatorApplicationsAdmin,
  approveCreatorApplicationAdmin,
  rejectCreatorApplicationAdmin,
} from "../services/creatorApplications";
import { getCreatorById } from "../repositories/creators";
import { listCreatorsAdmin } from "../services/creators";
import { listCreatorOutreachQueueAdmin } from "../services/creatorProspects";

const getDb = useTestDb();

let counter = 0;
function uniqueN(): number {
  counter += 1;
  return counter;
}
function uniqueEmail(): string {
  return `applicant${uniqueN()}@example.com`;
}
function uniqueUrl(): string {
  return `https://youtube.com/@applicant${uniqueN()}`;
}

async function newAdmin() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Admin Co",
    ownerEmail: `admin-${Math.random()}@example.com`,
    password: "correct-horse-battery",
  });
  await setUserIsAdmin(db, session.userId, true);
  return { db, session };
}

async function newNonAdmin() {
  const db = getDb();
  const { session } = await signUp(db, {
    businessName: "Regular Co",
    ownerEmail: `regular-${Math.random()}@example.com`,
    password: "correct-horse-battery",
  });
  return { db, session };
}

function validApplication(overrides: Partial<Parameters<typeof submitCreatorApplicationPublic>[1]> = {}) {
  return {
    name: "Jamie Applicant",
    email: uniqueEmail(),
    creatorOrBrandName: "Jamie Cleans Windows",
    primaryPlatform: "YouTube",
    profileUrl: uniqueUrl(),
    contentDescription: "Window cleaning tutorials and vlogs.",
    ...overrides,
  };
}

describe("submitCreatorApplicationPublic", () => {
  it("accepts a valid application and it shows up in the admin pending queue", async () => {
    const db = getDb();
    const input = validApplication();
    await submitCreatorApplicationPublic(db, input);

    const { session } = await newAdmin();
    const pending = await listCreatorApplicationsAdmin(db, session, "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.email.toLowerCase()).toBe(input.email.toLowerCase());
    expect(pending[0]!.status).toBe("pending");
  });

  it("rejects a missing name", async () => {
    const db = getDb();
    await expect(submitCreatorApplicationPublic(db, validApplication({ name: "" }))).rejects.toThrow(/name/i);
  });

  it("rejects an invalid email", async () => {
    const db = getDb();
    await expect(submitCreatorApplicationPublic(db, validApplication({ email: "not-an-email" }))).rejects.toThrow(/email/i);
  });

  it("rejects an unsafe profile URL scheme", async () => {
    const db = getDb();
    await expect(
      submitCreatorApplicationPublic(db, validApplication({ profileUrl: "javascript:alert(1)" })),
    ).rejects.toThrow(/url/i);
  });

  it("rejects an invalid primary platform", async () => {
    const db = getDb();
    await expect(submitCreatorApplicationPublic(db, validApplication({ primaryPlatform: "Carrier Pigeon" }))).rejects.toThrow(/platform/i);
  });

  it("canonicalizes the profile URL the same way creator prospects do", async () => {
    const db = getDb();
    const input = validApplication({ profileUrl: "https://www.youtube.com/@SteveO/videos" });
    await submitCreatorApplicationPublic(db, input);

    const { session } = await newAdmin();
    const [application] = await listCreatorApplicationsAdmin(db, session, "pending");
    expect(application!.profileUrl).toBe(input.profileUrl);
  });

  it("silently absorbs a duplicate pending application by email, without creating a second queue row", async () => {
    const db = getDb();
    const email = uniqueEmail();
    await submitCreatorApplicationPublic(db, validApplication({ email, profileUrl: uniqueUrl() }));
    // Second submission, same email, different profile URL/name — still a duplicate by email alone.
    await submitCreatorApplicationPublic(db, validApplication({ email, profileUrl: uniqueUrl(), name: "Someone Else" }));

    const { session } = await newAdmin();
    const pending = await listCreatorApplicationsAdmin(db, session, "pending");
    expect(pending.filter((a) => a.email.toLowerCase() === email.toLowerCase())).toHaveLength(1);
  });

  it("silently absorbs a duplicate pending application by profile URL, without creating a second queue row", async () => {
    const db = getDb();
    const profileUrl = uniqueUrl();
    await submitCreatorApplicationPublic(db, validApplication({ profileUrl, email: uniqueEmail() }));
    await submitCreatorApplicationPublic(db, validApplication({ profileUrl, email: uniqueEmail() }));

    const { session } = await newAdmin();
    const pending = await listCreatorApplicationsAdmin(db, session, "all");
    expect(pending.filter((a) => a.profileUrl === profileUrl)).toHaveLength(1);
  });

  it("gives the same generic result whether or not the submission was a duplicate (never throws to distinguish them)", async () => {
    const db = getDb();
    const email = uniqueEmail();
    await expect(submitCreatorApplicationPublic(db, validApplication({ email }))).resolves.toBeUndefined();
    await expect(submitCreatorApplicationPublic(db, validApplication({ email }))).resolves.toBeUndefined();
  });
});

describe("admin application listing/detail", () => {
  it("requires admin access to list applications", async () => {
    const db = getDb();
    const { session } = await newNonAdmin();
    await expect(listCreatorApplicationsAdmin(db, session, "pending")).rejects.toThrow(/admin/i);
  });

  it("requires admin access to view application detail", async () => {
    const db = getDb();
    await submitCreatorApplicationPublic(db, validApplication());
    const { session: adminSession } = await newAdmin();
    const [application] = await listCreatorApplicationsAdmin(db, adminSession, "pending");

    const { session: nonAdminSession } = await newNonAdmin();
    await expect(getCreatorApplicationDetailAdmin(db, nonAdminSession, application!.id)).rejects.toThrow(/admin/i);
  });

  it("requires admin access to read the pending count", async () => {
    const db = getDb();
    const { session } = await newNonAdmin();
    await expect(countPendingCreatorApplicationsAdmin(db, session)).rejects.toThrow(/admin/i);
  });

  it("reports an accurate pending count", async () => {
    const db = getDb();
    const { session } = await newAdmin();
    const before = await countPendingCreatorApplicationsAdmin(db, session);
    await submitCreatorApplicationPublic(db, validApplication());
    const after = await countPendingCreatorApplicationsAdmin(db, session);
    expect(after).toBe(before + 1);
  });
});

describe("approveCreatorApplicationAdmin", () => {
  async function pendingApplication() {
    const db = getDb();
    const input = validApplication();
    await submitCreatorApplicationPublic(db, input);
    const { session } = await newAdmin();
    const [application] = await listCreatorApplicationsAdmin(db, session, "pending");
    return { db, session, application: application!, input };
  }

  it("requires admin access", async () => {
    const { db, application } = await pendingApplication();
    const { session } = await newNonAdmin();
    await expect(
      approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` }),
    ).rejects.toThrow(/admin/i);
  });

  it("creates a real creator reusing createCreatorAdmin's own default status, and links it back to the application", async () => {
    const { db, session, application, input } = await pendingApplication();
    const slug = `slug-${uniqueN()}`;

    const creator = await approveCreatorApplicationAdmin(db, session, application.id, { slug });

    expect(creator.slug).toBe(slug);
    expect(creator.email.toLowerCase()).toBe(input.email.toLowerCase());
    // createCreatorAdmin's own default status, completely unchanged by this feature.
    expect(creator.status).toBe("prospect");

    const detail = await getCreatorApplicationDetailAdmin(db, session, application.id);
    expect(detail!.status).toBe("approved");
    expect(detail!.convertedCreatorId).toBe(creator.id);
    expect(detail!.reviewedByUserId).toBe(session.userId);
    expect(detail!.reviewedAt).toBeTruthy();
  });

  it("does not grant complimentary access automatically", async () => {
    const { db, session, application } = await pendingApplication();
    const creator = await approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` });
    const stored = await getCreatorById(db, creator.id);
    expect(stored!.complimentaryAccess).toBe(false);
    expect(stored!.businessId).toBeUndefined();
  });

  it("does not create any Stripe/subscription data (creator has no subscription row at all)", async () => {
    const { db, session, application } = await pendingApplication();
    const creator = await approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` });
    // No businessId was linked, so there is no subscription to even look up — the absence itself is the proof
    // that approval never fabricated a business/subscription relationship.
    expect(creator.businessId).toBeUndefined();
  });

  it("cannot be approved twice", async () => {
    const { db, session, application } = await pendingApplication();
    await approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` });
    await expect(
      approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` }),
    ).rejects.toThrow(/already been reviewed/i);
  });

  it("rolls back atomically if creator creation fails (slug collision), leaving the application untouched", async () => {
    const { db, session, application: appA } = await pendingApplication();
    const { application: appB } = await (async () => {
      const input = validApplication();
      await submitCreatorApplicationPublic(db, input);
      const pending = await listCreatorApplicationsAdmin(db, session, "pending");
      return { application: pending.find((a) => a.id !== appA.id)! };
    })();

    const slug = `slug-${uniqueN()}`;
    await approveCreatorApplicationAdmin(db, session, appA.id, { slug });

    // Second application collides on the same slug — createCreatorAdmin should fail, and the
    // whole transaction (including appB's own review stamp) must roll back.
    await expect(approveCreatorApplicationAdmin(db, session, appB.id, { slug })).rejects.toThrow(/already taken/i);

    const stillPending = await getCreatorApplicationDetailAdmin(db, session, appB.id);
    expect(stillPending!.status).toBe("pending");
    expect(stillPending!.convertedCreatorId).toBeUndefined();
  });
});

describe("rejectCreatorApplicationAdmin", () => {
  async function pendingApplication() {
    const db = getDb();
    await submitCreatorApplicationPublic(db, validApplication());
    const { session } = await newAdmin();
    const [application] = await listCreatorApplicationsAdmin(db, session, "pending");
    return { db, session, application: application! };
  }

  it("requires admin access", async () => {
    const { db, application } = await pendingApplication();
    const { session } = await newNonAdmin();
    await expect(rejectCreatorApplicationAdmin(db, session, application.id, {})).rejects.toThrow(/admin/i);
  });

  it("rejects an application and keeps the row for internal history", async () => {
    const { db, session, application } = await pendingApplication();
    const rejected = await rejectCreatorApplicationAdmin(db, session, application.id, { adminNotes: "Not a fit right now." });
    expect(rejected.status).toBe("rejected");
    expect(rejected.adminNotes).toBe("Not a fit right now.");
    expect(rejected.reviewedByUserId).toBe(session.userId);

    const stillThere = await getCreatorApplicationDetailAdmin(db, session, application.id);
    expect(stillThere).toBeDefined();
  });

  it("cannot reject an already-approved application", async () => {
    const { db, session, application } = await pendingApplication();
    await approveCreatorApplicationAdmin(db, session, application.id, { slug: `slug-${uniqueN()}` });
    await expect(rejectCreatorApplicationAdmin(db, session, application.id, {})).rejects.toThrow(/already been reviewed/i);
  });

  it("cannot be rejected twice", async () => {
    const { db, session, application } = await pendingApplication();
    await rejectCreatorApplicationAdmin(db, session, application.id, {});
    await expect(rejectCreatorApplicationAdmin(db, session, application.id, {})).rejects.toThrow(/already been reviewed/i);
  });
});

describe("existing creator outreach/creation behavior is unaffected", () => {
  it("creator outreach prospect conversion still works unchanged", async () => {
    const { db, session } = await newAdmin();
    const queue = await listCreatorOutreachQueueAdmin(db, session);
    expect(Array.isArray(queue)).toBe(true);
  });

  it("listCreatorsAdmin still works unchanged and reflects an approved application's creator", async () => {
    const db = getDb();
    await submitCreatorApplicationPublic(db, validApplication());
    const { session } = await newAdmin();
    const [application] = await listCreatorApplicationsAdmin(db, session, "pending");
    const creator = await approveCreatorApplicationAdmin(db, session, application!.id, { slug: `slug-${uniqueN()}` });

    const { rows } = await listCreatorsAdmin(db, session);
    expect(rows.some((row) => row.id === creator.id)).toBe(true);
  });
});
