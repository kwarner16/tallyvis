"use server";

import { redirect } from "next/navigation";
import { approveCreatorApplicationAdmin, rejectCreatorApplicationAdmin } from "@tallyvis/api";
import { requireAdminContext } from "@/lib/adminSession";

/**
 * Founding Creator Applications V1 — admin Server Actions (see
 * docs/decisions/0043-creator-applications.md). Every action calls
 * `requireAdminContext()` first, same as every other `/admin/*` action
 * in this codebase; the `services/creatorApplications.ts` functions
 * underneath independently re-check admin access too.
 */

export interface ApproveApplicationFormState {
  error?: string;
}

export async function approveCreatorApplicationAction(
  _prevState: ApproveApplicationFormState,
  formData: FormData,
): Promise<ApproveApplicationFormState> {
  const { db, session } = await requireAdminContext();
  const applicationId = String(formData.get("applicationId") ?? "");

  let creatorId: string;
  try {
    const creator = await approveCreatorApplicationAdmin(db, session, applicationId, {
      slug: String(formData.get("slug") ?? ""),
      name: String(formData.get("name") ?? "") || undefined,
      email: String(formData.get("email") ?? "") || undefined,
      platform: String(formData.get("platform") ?? "") || undefined,
      profileUrl: String(formData.get("profileUrl") ?? "") || undefined,
      adminNotes: String(formData.get("adminNotes") ?? "") || undefined,
    });
    creatorId = creator.id;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not approve this application." };
  }

  redirect(`/admin/creators/${creatorId}`);
}

export interface RejectApplicationFormState {
  error?: string;
}

export async function rejectCreatorApplicationAction(
  _prevState: RejectApplicationFormState,
  formData: FormData,
): Promise<RejectApplicationFormState> {
  const { db, session } = await requireAdminContext();
  const applicationId = String(formData.get("applicationId") ?? "");

  try {
    await rejectCreatorApplicationAdmin(db, session, applicationId, {
      adminNotes: String(formData.get("adminNotes") ?? ""),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not reject this application." };
  }

  redirect("/admin/creators/applications");
}
