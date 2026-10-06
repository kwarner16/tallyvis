import type { Queryable } from "../db/pg/client";
import { isGrowthReplyCategory, GROWTH_REPLY_UNSUBSCRIBE_CATEGORIES, type GrowthReplyCategory } from "@tallyvis/config";
import * as sendersRepo from "../repositories/growthSendingAccounts";
import * as credentialsRepo from "../repositories/growthSendingAccountCredentials";
import * as touchesRepo from "../repositories/growthTouches";
import * as leadsRepo from "../repositories/growthLeads";
import * as repliesRepo from "../repositories/growthReplies";
import * as auditRepo from "../repositories/growthAuditLog";
import { getValidGmailAccessToken } from "./growthGmailConnection";
import { suppressAfterBounceOrUnsubscribe } from "./growthSuppression";
import { GrowthProviderError } from "../growthProviders/types";

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0047-growth-engine-phase-2-providers.md). Polls each
 * connected Gmail sending account's SENT threads for a genuine reply or
 * a hard bounce. No Pub/Sub/push infrastructure — this runs from the
 * existing `growth-replies` cron sweep.
 *
 * NEVER generates or sends a substantive automated reply — recording a
 * detected reply only ever (a) stops every pending automated touch for
 * that lead (reusing the exact Phase 1 logic
 * `recordGrowthReplyAdmin`/the unsubscribe-link handler already use)
 * and (b) classifies it with a small keyword heuristic for Kyle's own
 * triage. A real sales conversation is always handled by a human.
 */

const LOOKBACK_DAYS = 30;

/** Same `GMAIL_API_BASE_URL` override seam as growthProviders/outboundSending.ts/googleOAuthClient.ts — see that file's own comment. */
function resolveGmailApiBase(): string {
  return `${process.env.GMAIL_API_BASE_URL?.trim() || "https://gmail.googleapis.com"}/gmail/v1/users/me`;
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessage {
  id: string;
  threadId: string;
  payload?: {
    headers?: { name: string; value: string }[];
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailMessagePart[];
  };
}

interface GmailThread {
  id: string;
  messages?: GmailMessage[];
}

function headerValue(message: GmailMessage, name: string): string | undefined {
  return message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;
}

function extractEmailAddress(headerFrom: string | undefined): string {
  if (!headerFrom) return "";
  const match = /<([^>]+)>/.exec(headerFrom);
  return (match ? match[1]! : headerFrom).trim().toLowerCase();
}

function decodeBase64Url(data: string): string {
  return Buffer.from(data, "base64url").toString("utf8");
}

function extractPlainTextBody(part: GmailMessagePart | undefined): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts ?? []) {
    const text = extractPlainTextBody(child);
    if (text) return text;
  }
  return "";
}

async function gmailGet<T>(accessToken: string, path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${resolveGmailApiBase()}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  } catch {
    throw new GrowthProviderError("Could not reach Gmail while polling for replies.", "provider-error");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new GrowthProviderError("Gmail rejected a reply-polling request as unauthorized -- the connection may need to be reconnected.", "not-configured");
    }
    throw new GrowthProviderError(`Gmail rejected a reply-polling request (status ${response.status}).`, "provider-error");
  }
  return (await response.json()) as T;
}

const BOUNCE_SENDER_PATTERN = /mailer-daemon|postmaster/i;
const BOUNCE_SUBJECT_PATTERN = /delivery status notification|undelivered mail returned to sender|mail delivery failed|returned mail|delivery incomplete/i;

const UNSUBSCRIBE_KEYWORDS = /\b(unsubscribe|stop emailing|remove me|opt out)\b/i;
const NOT_INTERESTED_KEYWORDS = /\b(not interested|no thanks|not a fit|no longer)\b/i;
const DEMO_KEYWORDS = /\b(demo|would love to see|schedule a call|book a time)\b/i;
const INTERESTED_KEYWORDS = /\b(interested|tell me more|sounds good|sign me up)\b/i;
const OOO_KEYWORDS = /\b(out of office|on vacation|annual leave|away from my desk)\b/i;

/**
 * A small keyword heuristic, NOT an LLM call — classification good
 * enough for triage ordering, never a basis for anything destructive
 * beyond the Phase 1 "a reply stops automation" rule, which applies
 * identically regardless of category.
 */
function classifyReplyHeuristically(text: string): { category: GrowthReplyCategory; confidence: number } {
  const lower = text.toLowerCase();
  if (UNSUBSCRIBE_KEYWORDS.test(lower)) return { category: "unsubscribe", confidence: 0.7 };
  if (OOO_KEYWORDS.test(lower)) return { category: "out_of_office", confidence: 0.6 };
  if (DEMO_KEYWORDS.test(lower)) return { category: "demo_requested", confidence: 0.5 };
  if (NOT_INTERESTED_KEYWORDS.test(lower)) return { category: "not_interested", confidence: 0.5 };
  if (INTERESTED_KEYWORDS.test(lower)) return { category: "interested", confidence: 0.4 };
  return { category: "unknown", confidence: 0.2 };
}

export interface GmailReplyPollResult {
  threadId: string;
  kind: "reply" | "bounce" | "skipped";
  leadId?: string;
}

export async function pollGmailForRepliesAndBounces(db: Queryable): Promise<GmailReplyPollResult[]> {
  const results: GmailReplyPollResult[] = [];
  const accounts = await sendersRepo.listGrowthSendingAccounts(db);
  const sinceIso = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();

  for (const account of accounts) {
    const credential = await credentialsRepo.getGrowthSendingAccountCredential(db, account.id);
    if (!credential) continue; // Not connected -- nothing to poll for this account.

    const alreadyReplied = await repliesRepo.listRepliedThreadIds(db, account.id);
    const threads = await touchesRepo.listSentTouchesWithThreadsForAccount(db, account.id, sinceIso);

    for (const touch of threads) {
      if (!touch.providerThreadId || alreadyReplied.has(touch.providerThreadId)) continue;

      let accessToken: string;
      try {
        ({ accessToken } = await getValidGmailAccessToken(db, account.id));
      } catch (err) {
        console.error(`Growth Engine Gmail reply poll: could not get a valid access token for sending account "${account.id}":`, err);
        break; // Skip the rest of this account's threads this sweep -- a credential problem, not a per-thread one.
      }

      let thread: GmailThread;
      try {
        thread = await gmailGet<GmailThread>(accessToken, `/threads/${touch.providerThreadId}?format=full`);
      } catch (err) {
        console.error(`Growth Engine Gmail reply poll: could not fetch thread "${touch.providerThreadId}":`, err);
        continue;
      }

      const messages = thread.messages ?? [];
      const latest = messages[messages.length - 1];
      if (!latest || messages.length < 2) {
        results.push({ threadId: touch.providerThreadId, kind: "skipped" });
        continue; // Only our own sent message(s) exist -- no reply yet.
      }

      const latestFrom = extractEmailAddress(headerValue(latest, "From"));
      if (latestFrom === account.email.toLowerCase()) {
        results.push({ threadId: touch.providerThreadId, kind: "skipped" });
        continue; // The newest message is our own (e.g. a follow-up we sent) -- not a reply.
      }

      const subject = headerValue(latest, "Subject") ?? "";
      const isBounce = BOUNCE_SENDER_PATTERN.test(latestFrom) && BOUNCE_SUBJECT_PATTERN.test(subject) ? true : BOUNCE_SENDER_PATTERN.test(latestFrom);

      const lead = await leadsRepo.getGrowthLeadById(db, touch.leadId);
      if (!lead) continue;

      if (isBounce) {
        await touchesRepo.markGrowthTouchBounced(db, touch.id);
        await leadsRepo.setGrowthLeadStatus(db, lead.id, "bounced");
        await touchesRepo.cancelAllPendingGrowthTouchesForLead(db, lead.id, "Hard bounce detected via Gmail.");
        if (lead.primaryContactEmail) {
          await suppressAfterBounceOrUnsubscribe(db, lead.primaryContactEmail, "hard_bounce", "gmail-bounce-detection");
        }
        await auditRepo.recordGrowthAuditLogEntry(db, {
          eventType: "suppressed",
          targetType: "growth_lead",
          targetId: lead.id,
          details: { reason: "hard_bounce", threadId: touch.providerThreadId, messageId: latest.id },
        });
        results.push({ threadId: touch.providerThreadId, kind: "bounce", leadId: lead.id });
        continue;
      }

      const bodyText = extractPlainTextBody(latest.payload) || "(no plain-text body found)";
      const { category, confidence } = classifyReplyHeuristically(bodyText);
      const finalCategory = isGrowthReplyCategory(category) ? category : "unknown";

      const recorded = await repliesRepo.recordGrowthReplyIfAbsent(db, {
        leadId: lead.id,
        campaignId: touch.campaignId,
        matchedTouchId: touch.id,
        sendingAccountId: account.id,
        providerThreadId: touch.providerThreadId,
        providerMessageId: latest.id,
        rawText: bodyText.slice(0, 10_000),
        category: finalCategory,
        confidence,
        classifiedBy: "heuristic",
      });
      if (!recorded) {
        results.push({ threadId: touch.providerThreadId, kind: "skipped" });
        continue; // Already ingested on a prior poll.
      }

      const isUnsubscribe = (GROWTH_REPLY_UNSUBSCRIBE_CATEGORIES as readonly GrowthReplyCategory[]).includes(finalCategory);
      await leadsRepo.setGrowthLeadStatus(db, lead.id, isUnsubscribe ? "unsubscribed" : "replied", { repliedAt: new Date().toISOString() });
      await touchesRepo.cancelAllPendingGrowthTouchesForLead(db, lead.id, `Reply received via Gmail (${finalCategory}).`);
      if (isUnsubscribe && lead.primaryContactEmail) {
        await suppressAfterBounceOrUnsubscribe(db, lead.primaryContactEmail, "unsubscribe", "gmail-reply-detection");
      }
      await auditRepo.recordGrowthAuditLogEntry(db, {
        eventType: "reply_received",
        targetType: "growth_lead",
        targetId: lead.id,
        details: { category: finalCategory, threadId: touch.providerThreadId, messageId: latest.id, classifiedBy: "heuristic" },
      });
      results.push({ threadId: touch.providerThreadId, kind: "reply", leadId: lead.id });
    }
  }

  return results;
}
