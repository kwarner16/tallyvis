import { isCreatorApplicationPlatform } from "@tallyvis/config";
import type { AuthSession } from "../auth/session";
import type { Queryable } from "../db/pg/client";
import { isAdminSession } from "./auth";
import { createCreatorAdmin, type CreateCreatorInput, type Creator } from "./creators";
import { normalizeEmail, isSafeHttpUrl, normalizeProfileUrl, parseFollowersApprox } from "./creatorProspects";
import * as applicationsRepo from "../repositories/creatorApplications";
import type { CreatorApplication, CreatorApplicationStatusFilter } from "../repositories/creatorApplications";

export type { CreatorApplication, CreatorApplicationStatusFilter } from "../repositories/creatorApplications";

/**
 * Founding Creator Applications V1 (see
 * docs/decisions/0043-creator-applications.md) — the INBOUND counterpart
 * to the Founding Creator Outreach Tracker. Every ADMIN-facing exported
 * function here independently re-verifies admin access, the same
 * `requireAdmin` pattern every other admin service in this codebase
 * already establishes. `submitCreatorApplicationPublic` is the one
 * exception — it's the public `/creators/join` form's own entry point
 * and intentionally takes no session at all.
 */

async function requireAdmin(db: Queryable, session: AuthSession): Promise<void> {
  if (!(await isAdminSession(db, session))) {
    throw new Error("Admin access required.");
  }
}

const NAME_MAX_LENGTH = 200;
const TEXT_FIELD_MAX_LENGTH = 500;
const DESCRIPTION_MAX_LENGTH = 4000;
const WHY_JOIN_MAX_LENGTH = 4000;
const NOTES_MAX_LENGTH = 4000;
const MAX_OTHER_PLATFORMS = 10;

function clean(value: string | undefined, maxLength: number): string {
  return (value ?? "").trim().slice(0, maxLength);
}

// ---------------------------------------------------------------------------
// Public submission
// ---------------------------------------------------------------------------

export interface SubmitCreatorApplicationInput {
  name: string;
  email: string;
  creatorOrBrandName: string;
  primaryPlatform: string;
  profileUrl: string;
  otherPlatformUrls?: string[];
  contentDescription: string;
  followersApprox?: string;
  whyJoin?: string;
}

/**
 * Validates and stores a public application — never creates a creator,
 * never activates anything, never grants complimentary access (see the
 * ADR's "Approval architecture" section for why that's a SEPARATE,
 * explicit admin step). A pending duplicate (same normalized email or
 * profile URL already awaiting review) is silently absorbed rather than
 * creating a second queue row — the caller always gets the same
 * confirmation either way, so this function deliberately returns nothing
 * that would let a public caller distinguish "created" from "duplicate
 * absorbed."
 */
export async function submitCreatorApplicationPublic(db: Queryable, input: SubmitCreatorApplicationInput): Promise<void> {
  const name = clean(input.name, NAME_MAX_LENGTH);
  if (!name) throw new Error("Please enter your name.");

  const normalizedEmail = normalizeEmail(input.email);
  if (!normalizedEmail) throw new Error("Please enter a valid email address.");

  const creatorOrBrandName = clean(input.creatorOrBrandName, NAME_MAX_LENGTH);
  if (!creatorOrBrandName) throw new Error("Please enter your creator/channel/business name.");

  if (!isCreatorApplicationPlatform(input.primaryPlatform)) {
    throw new Error("Please choose a valid primary platform.");
  }

  const profileUrl = clean(input.profileUrl, TEXT_FIELD_MAX_LENGTH);
  if (!profileUrl || !isSafeHttpUrl(profileUrl)) {
    throw new Error("Please enter a valid http(s) profile URL.");
  }
  const normalizedProfileUrl = normalizeProfileUrl(profileUrl);

  const contentDescription = clean(input.contentDescription, DESCRIPTION_MAX_LENGTH);
  if (!contentDescription) throw new Error("Please tell us what kind of content you make.");

  const otherPlatforms = (input.otherPlatformUrls ?? [])
    .map((url) => url.trim())
    .filter((url) => isSafeHttpUrl(url))
    .slice(0, MAX_OTHER_PLATFORMS);

  const followersApprox = parseFollowersApprox(input.followersApprox);
  const whyJoin = input.whyJoin ? clean(input.whyJoin, WHY_JOIN_MAX_LENGTH) || undefined : undefined;

  const existingPending = await applicationsRepo.findPendingCreatorApplicationByIdentity(db, {
    normalizedEmail,
    normalizedProfileUrl,
  });
  if (existingPending) return;

  await applicationsRepo.createCreatorApplication(db, {
    name,
    email: input.email.trim(),
    normalizedEmail,
    creatorOrBrandName,
    primaryPlatform: input.primaryPlatform,
    profileUrl,
    normalizedProfileUrl,
    otherPlatforms,
    contentDescription,
    followersApprox,
    whyJoin,
  });
}

// ---------------------------------------------------------------------------
// Admin review queue
// ---------------------------------------------------------------------------

export async function listCreatorApplicationsAdmin(
  db: Queryable,
  session: AuthSession,
  filter: CreatorApplicationStatusFilter = "pending",
): Promise<CreatorApplication[]> {
  await requireAdmin(db, session);
  return applicationsRepo.listCreatorApplications(db, filter);
}

export async function getCreatorApplicationDetailAdmin(db: Queryable, session: AuthSession, id: string): Promise<CreatorApplication | undefined> {
  await requireAdmin(db, session);
  return applicationsRepo.getCreatorApplicationById(db, id);
}

export async function countPendingCreatorApplicationsAdmin(db: Queryable, session: AuthSession): Promise<number> {
  await requireAdmin(db, session);
  return applicationsRepo.countPendingCreatorApplications(db);
}

export interface RejectCreatorApplicationInput {
  adminNotes?: string;
}

export async function rejectCreatorApplicationAdmin(
  db: Queryable,
  session: AuthSession,
  id: string,
  input: RejectCreatorApplicationInput,
): Promise<CreatorApplication> {
  await requireAdmin(db, session);

  const updated = await applicationsRepo.rejectCreatorApplication(db, id, {
    adminNotes: clean(input.adminNotes, NOTES_MAX_LENGTH),
    reviewedByUserId: session.userId,
  });
  if (!updated) {
    throw new Error("This application was not found, or has already been reviewed.");
  }
  return updated;
}

export interface ApproveCreatorApplicationInput {
  slug: string;
  name?: string;
  email?: string;
  platform?: string;
  profileUrl?: string;
  adminNotes?: string;
}

/**
 * The one safe, explicit link from a creator APPLICATION to a real
 * `creators` row — reuses `createCreatorAdmin` entirely unchanged
 * rather than re-implementing creator creation, identical reasoning to
 * `services/creatorProspects.ts`'s `convertProspectToCreatorAdmin`.
 * Deliberately does NOT pass `status: "active"` — the new creator is
 * created in `createCreatorAdmin`'s own default ("prospect") status, so
 * activation, complimentary access, business linking, and everything
 * else about the Founding Creator Program continues through its
 * existing, unchanged admin workflow (`/admin/creators/[id]`). Submitting
 * (or approving) an application implies none of that automatically.
 *
 * Wrapped in a single transaction with the conditional
 * `approveCreatorApplication` update: if a concurrent double-submit
 * loses the race (the application was already reviewed by another
 * request), the whole transaction — INCLUDING the just-created creator
 * row — rolls back, so a lost race can never leave an orphaned,
 * unlinked creator behind. A slug collision (or any other
 * `createCreatorAdmin` failure) rolls back the same way, before the
 * application is ever marked reviewed.
 */
export async function approveCreatorApplicationAdmin(
  db: Queryable,
  session: AuthSession,
  applicationId: string,
  input: ApproveCreatorApplicationInput,
): Promise<Creator> {
  await requireAdmin(db, session);

  return db.transaction(async (tx) => {
    const application = await applicationsRepo.getCreatorApplicationById(tx, applicationId);
    if (!application) throw new Error(`Creator application "${applicationId}" not found.`);
    if (application.status !== "pending") {
      throw new Error("This application has already been reviewed.");
    }

    const createInput: CreateCreatorInput = {
      slug: input.slug,
      name: input.name?.trim() || application.creatorOrBrandName,
      email: input.email?.trim() || application.email,
      platform: input.platform ?? application.primaryPlatform,
      profileUrl: input.profileUrl ?? application.profileUrl,
      notes: `Approved from creator application "${application.creatorOrBrandName}" (${application.email}).`,
    };

    const creator = await createCreatorAdmin(tx, session, createInput);

    const linked = await applicationsRepo.approveCreatorApplication(tx, applicationId, {
      creatorId: creator.id,
      adminNotes: clean(input.adminNotes, NOTES_MAX_LENGTH),
      reviewedByUserId: session.userId,
    });
    if (!linked) {
      throw new Error("This application has already been reviewed.");
    }
    return creator;
  });
}
