import type { Queryable } from "../db/pg/client";
import { GrowthProviderError } from "./types";
import { pollGmailForRepliesAndBounces, type GmailReplyPollResult } from "../services/growthGmailReplies";

/**
 * Autonomous Growth Engine, Phase 1 (see
 * docs/decisions/0046-autonomous-growth-engine.md), extended in Phase 2
 * (ADR 0047) with a real Gmail implementation. No Pub/Sub/push
 * infrastructure — polling only, staying inside the same cron-sweep
 * architecture every other Growth Engine job already uses. `manual`
 * (Kyle logs a reply by hand) remains available and remains the
 * default; this phase never auto-sends a substantive reply regardless
 * of which provider is selected — see `growthGmailReplies.ts`'s own
 * comment.
 *
 * `pollReplies()` now takes `db` (Phase 2 addition) because a real
 * provider needs to look up connected sending accounts and their sent
 * threads.
 */

export interface InboundReplyProvider {
  readonly name: string;
  pollReplies(db: Queryable): Promise<GmailReplyPollResult[]>;
}

const manualProvider: InboundReplyProvider = {
  name: "manual",
  async pollReplies() {
    return [];
  },
};

const gmailProvider: InboundReplyProvider = {
  name: "gmail",
  async pollReplies(db) {
    return pollGmailForRepliesAndBounces(db);
  },
};

function resolveInboundReplyProvider(): InboundReplyProvider {
  const selected = process.env.INBOUND_REPLY_PROVIDER?.trim() || "manual";
  if (selected === "manual") return manualProvider;
  if (selected === "gmail") return gmailProvider;
  throw new GrowthProviderError(
    `Unknown INBOUND_REPLY_PROVIDER "${selected}". Expected "manual" or "gmail".`,
    "not-configured",
  );
}

export async function pollInboundReplies(db: Queryable): Promise<GmailReplyPollResult[]> {
  const provider = resolveInboundReplyProvider();
  return provider.pollReplies(db);
}
