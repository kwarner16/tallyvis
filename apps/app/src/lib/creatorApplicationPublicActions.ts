"use server";

import { headers } from "next/headers";
import { getDb, submitCreatorApplicationPublic } from "@tallyvis/api";
import { CREATOR_APPLICATION_PLATFORMS } from "@tallyvis/config";
import { sanitizeForPublicDisplay } from "./errorSanitization";

/**
 * The public `/creators/join` application form's entry point (see
 * docs/decisions/0045-creator-applications.md). Unauthenticated — no
 * `requireContext()` — same shape as `publicActions.ts`'s estimator
 * actions. Lives in apps/app (not apps/web) because this app is the only
 * one with database access (see docs/decisions/0002-app-separation.md);
 * apps/web's `/creators` page links here with a plain absolute URL.
 *
 * Submission ONLY ever creates a `creator_applications` row — never a
 * creator, never activation, never complimentary access, never Stripe
 * data, never affiliate attribution. See `submitCreatorApplicationPublic`
 * for the one explicit admin approval step that's required before any
 * of that can happen.
 */

export interface CreatorApplicationFormState {
  submitted?: boolean;
  error?: string;
}

const GENERIC_FAILURE_MESSAGE = "Something went wrong submitting your application. Please try again in a moment.";

/** Best-effort, single-process per-IP throttle — same documented limitation as every other public form in this codebase (resets on cold start, not a distributed rate limiter). */
const SUBMIT_COOLDOWN_MS = 30 * 1000;
const lastSubmitAt = new Map<string, number>();

function isThrottled(key: string): boolean {
  const last = lastSubmitAt.get(key);
  return last !== undefined && Date.now() - last < SUBMIT_COOLDOWN_MS;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function submitCreatorApplicationAction(
  _prevState: CreatorApplicationFormState,
  formData: FormData,
): Promise<CreatorApplicationFormState> {
  // Honeypot — hidden from sighted/screen-reader users (see the form markup). A bot that fills every field gets a fake success.
  if (String(formData.get("company") ?? "").trim() !== "") {
    return { submitted: true };
  }

  const key = await clientKey();
  if (isThrottled(key)) {
    return { error: "You're submitting a bit fast — please wait a moment and try again." };
  }

  const primaryPlatform = String(formData.get("primaryPlatform") ?? "").trim();
  if (!(CREATOR_APPLICATION_PLATFORMS as readonly string[]).includes(primaryPlatform)) {
    return { error: "Please choose a valid primary platform." };
  }

  const otherPlatformUrls = String(formData.get("otherPlatformUrls") ?? "")
    .split(/[\n,]/)
    .map((url) => url.trim())
    .filter(Boolean);

  try {
    await submitCreatorApplicationPublic(getDb(), {
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      creatorOrBrandName: String(formData.get("creatorOrBrandName") ?? ""),
      primaryPlatform,
      profileUrl: String(formData.get("profileUrl") ?? ""),
      otherPlatformUrls,
      contentDescription: String(formData.get("contentDescription") ?? ""),
      followersApprox: String(formData.get("followersApprox") ?? ""),
      whyJoin: String(formData.get("whyJoin") ?? ""),
    });
  } catch (err) {
    return { error: sanitizeForPublicDisplay(err, GENERIC_FAILURE_MESSAGE) };
  }

  lastSubmitAt.set(key, Date.now());
  return { submitted: true };
}
