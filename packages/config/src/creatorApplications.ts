/**
 * Founding Creator Applications V1 — the INBOUND counterpart to the
 * Founding Creator Outreach Tracker (`creatorOutreachTracker.ts`). Shared
 * between `services/api` (validation) and `apps/app` (public form +
 * admin UI labels), the same "policy/display constants live in
 * packages/config" shape every other creator-program file already uses.
 */

export type CreatorApplicationStatus = "pending" | "approved" | "rejected";

export const CREATOR_APPLICATION_STATUSES: readonly CreatorApplicationStatus[] = ["pending", "approved", "rejected"];

export function isCreatorApplicationStatus(value: string): value is CreatorApplicationStatus {
  return (CREATOR_APPLICATION_STATUSES as readonly string[]).includes(value);
}

export const CREATOR_APPLICATION_STATUS_LABELS: Record<CreatorApplicationStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

/** The public application form's "Primary platform" options — a fixed select, not free text, so the server can validate against this exact list rather than trusting arbitrary input. */
export const CREATOR_APPLICATION_PLATFORMS = [
  "YouTube",
  "TikTok",
  "Instagram",
  "Facebook",
  "Podcast",
  "X",
  "LinkedIn",
  "Other",
] as const;

export type CreatorApplicationPlatform = (typeof CREATOR_APPLICATION_PLATFORMS)[number];

export function isCreatorApplicationPlatform(value: string): value is CreatorApplicationPlatform {
  return (CREATOR_APPLICATION_PLATFORMS as readonly string[]).includes(value);
}
