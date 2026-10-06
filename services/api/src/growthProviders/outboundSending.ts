import type { Queryable } from "../db/pg/client";
import { GrowthProviderError } from "./types";
import { getValidGmailAccessToken } from "../services/growthGmailConnection";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md, ADR adjustment #7),
 * extended in Phase 2 (ADR 0047) with a real Gmail implementation.
 * This file NEVER imports anything from `../notifications/` and has NO
 * fallback branch to that package's `sendEmail()` — Growth Engine
 * outbound must stay on a completely separate reputation path from
 * transactional email (root CLAUDE.md, spec section 8). A missing/
 * unconfigured provider simply leaves outbound unavailable; it never
 * silently falls back to the transactional sender/address.
 *
 * `send()` now takes `db` (Phase 2 addition) because a real provider
 * needs to look up/refresh the sending account's own OAuth credential
 * — the dev provider below simply ignores it.
 */

export interface GrowthOutboundMessage {
  sendingAccountId: string;
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  /** Our own deterministic Message-ID for this touch — always set (see growthTouches.ts). */
  messageIdHeader: string;
  /** The PRIOR touch's messageIdHeader, when this is a follow-up that should chain into the same Gmail thread. */
  inReplyToMessageIdHeader?: string;
  /** Set when continuing an existing Gmail thread (a follow-up); omitted for a brand-new conversation. */
  providerThreadId?: string;
  /** The raw unsubscribe URL (already embedded in `text`'s own footer too) — also sent as a real `List-Unsubscribe` header. */
  unsubscribeUrl?: string;
}

export interface GrowthOutboundSendResult {
  providerMessageId?: string;
  providerThreadId?: string;
}

export interface OutboundSendingProvider {
  readonly name: string;
  send(db: Queryable, message: GrowthOutboundMessage): Promise<GrowthOutboundSendResult>;
}

const devProvider: OutboundSendingProvider = {
  name: "dev",
  async send(_db, message) {
    console.log(
      `[growth-engine:dev-email] from=${message.fromEmail} to=${message.to} subject=${JSON.stringify(message.subject)} (not actually sent)`,
    );
    return {};
  },
};

function base64urlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

/** Builds a plain-text RFC 2822 message — minimal headers, no HTML part, matching the founder-to-founder/non-marketing-template tone this content is already generated with. */
function buildRawMimeMessage(message: GrowthOutboundMessage): string {
  const headers = [
    `From: ${message.fromEmail}`,
    `To: ${message.to}`,
    `Subject: ${message.subject}`,
    `Message-ID: ${message.messageIdHeader}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
  ];
  if (message.inReplyToMessageIdHeader) {
    headers.push(`In-Reply-To: ${message.inReplyToMessageIdHeader}`);
    headers.push(`References: ${message.inReplyToMessageIdHeader}`);
  }
  if (message.unsubscribeUrl) {
    headers.push(`List-Unsubscribe: <${message.unsubscribeUrl}>`);
    headers.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
  }
  return `${headers.join("\r\n")}\r\n\r\n${message.text}`;
}

/**
 * Real Gmail API base — overridable via `GMAIL_API_BASE_URL` (read
 * once, here). This is the SAME seam `stripeProvider.test.ts`/
 * `googleOAuth.test.ts` already establish for every other third-party
 * HTTP client in this codebase: a real local `http.createServer`
 * stands in for Google during tests, pointed at by this env var,
 * never a mocked `fetch`. Also legitimately useful outside tests (a
 * regional/enterprise API gateway), so it costs nothing to make real.
 */
function resolveGmailApiBase(): string {
  return process.env.GMAIL_API_BASE_URL?.trim() || "https://gmail.googleapis.com";
}

/**
 * Real Gmail API implementation. Idempotency is NOT this provider's
 * job — `growth_touches`' own unique touch identity plus
 * `beginSendingGrowthTouch`'s conditional transition (see
 * `services/growthSending.ts`) is what prevents a double-send; Gmail
 * itself has no send-side idempotency key to pass. This function is
 * called at most once per real send attempt by that caller.
 */
const gmailProvider: OutboundSendingProvider = {
  name: "gmail",
  async send(db, message) {
    const { accessToken, connectedGoogleEmail } = await getValidGmailAccessToken(db, message.sendingAccountId);
    if (connectedGoogleEmail.toLowerCase() !== message.fromEmail.toLowerCase()) {
      throw new GrowthProviderError(
        `Sending account "${message.sendingAccountId}" is configured as ${message.fromEmail} but its connected Gmail account is ${connectedGoogleEmail}. Reconnect the correct account before sending.`,
        "not-configured",
      );
    }

    const raw = base64urlEncode(buildRawMimeMessage(message));
    let response: Response;
    try {
      response = await fetch(`${resolveGmailApiBase()}/gmail/v1/users/me/messages/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(message.providerThreadId ? { raw, threadId: message.providerThreadId } : { raw }),
      });
    } catch {
      throw new GrowthProviderError("Could not reach Gmail to send this message.", "provider-error");
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      console.error(`Growth Engine Gmail send failed (status ${response.status}): ${body}`);
      if (response.status === 401 || response.status === 403) {
        throw new GrowthProviderError("Gmail rejected this send as unauthorized — the connection may need to be reconnected.", "not-configured");
      }
      if (response.status === 429) {
        throw new GrowthProviderError("Gmail rate-limited this send.", "rate-limit");
      }
      throw new GrowthProviderError(`Gmail rejected this send (status ${response.status}).`, "provider-error");
    }

    const body = (await response.json()) as { id?: string; threadId?: string };
    return { providerMessageId: body.id, providerThreadId: body.threadId };
  },
};

function resolveOutboundSendingProvider(): OutboundSendingProvider {
  const selected = process.env.GROWTH_OUTBOUND_PROVIDER?.trim() || "dev";
  if (selected === "dev") return devProvider;
  if (selected === "gmail") return gmailProvider;
  throw new GrowthProviderError(`Unknown GROWTH_OUTBOUND_PROVIDER "${selected}". Expected "dev" or "gmail".`, "not-configured");
}

export function isUsingDevGrowthOutboundProvider(): boolean {
  try {
    return resolveOutboundSendingProvider().name === "dev";
  } catch {
    return true;
  }
}

export async function sendGrowthOutboundEmail(db: Queryable, message: GrowthOutboundMessage): Promise<GrowthOutboundSendResult> {
  const provider = resolveOutboundSendingProvider();
  return provider.send(db, message);
}
