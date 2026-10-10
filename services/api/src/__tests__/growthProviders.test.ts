import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { RequestListener, Server } from "node:http";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useTestDb } from "./testHarness";
import { signUp } from "../services/auth";
import { setUserIsAdmin } from "../repositories/users";
import { hunterDiscoverCompanies, hunterDomainSearch, hunterVerifyEmail } from "../growthProviders/hunterClient";
import { GrowthProviderError } from "../growthProviders/types";
import { mapHunterStatus } from "../growthProviders/emailVerification";
import { sendGrowthOutboundEmail, type GrowthOutboundMessage } from "../growthProviders/outboundSending";
import { encryptGrowthCredential } from "../growthProviders/credentialEncryption";
import { pollGmailForRepliesAndBounces } from "../services/growthGmailReplies";
import { sendClaimedGrowthTouch } from "../services/growthSending";
import { approveAndSendGrowthTouchAdmin } from "../services/growthQueueBuilder";
import { setGlobalRolloutModeAdmin, setGrowthComplianceSettingsAdmin } from "../services/growthSettings";
import { createGrowthSendingAccountAdmin, updateGrowthSendingAccountAdmin } from "../services/growthSendingAccounts";
import { createGrowthCampaignAdmin, setGrowthCampaignActiveAdmin, setGrowthCampaignRolloutModeAdmin } from "../services/growthCampaigns";
import { createGrowthLeadAdmin, scoreGrowthLeadAdmin } from "../services/growthLeads";
import * as credentialsRepo from "../repositories/growthSendingAccountCredentials";
import * as touchesRepo from "../repositories/growthTouches";
import * as leadsRepo from "../repositories/growthLeads";
import * as repliesRepo from "../repositories/growthReplies";
import { upsertGrowthEmailVerification } from "../repositories/growthEmailVerifications";

const getDb = useTestDb();

/**
 * Autonomous Growth Engine, Phase 2 (see
 * docs/decisions/0045-growth-engine-phase-2-providers.md). Hunter/Gmail
 * HTTP clients are verified against a LOCAL fake HTTP server standing
 * in for the real API — the exact same convention
 * `stripeProvider.test.ts`/`googleOAuth.test.ts` already establish in
 * this codebase, never a mocked `fetch`. Nothing here is a live call
 * against the real Hunter.io or Gmail API — there is no key/credential
 * available in this environment to do that with (see the Phase 2
 * deliverables writeup's own callout).
 */

beforeAll(() => {
  process.env.GROWTH_OAUTH_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

afterEach(() => {
  server?.close();
  server = undefined;
  delete process.env.GMAIL_API_BASE_URL;
  delete process.env.GROWTH_OUTBOUND_PROVIDER;
  delete process.env.EMAIL_VERIFICATION_PROVIDER;
  delete process.env.LEAD_DISCOVERY_PROVIDER;
  delete process.env.HUNTER_API_KEY;
  delete process.env.INBOUND_REPLY_PROVIDER;
});

let server: Server | undefined;
function listen(handler: RequestListener): Promise<string> {
  return new Promise((resolve) => {
    server = createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

async function newAdmin() {
  const db = getDb();
  const { session } = await signUp(db, { businessName: "Admin Co", ownerEmail: `admin-${Math.random()}@example.com`, password: "correct-horse-battery" });
  await setUserIsAdmin(db, session.userId, true);
  return { db, session };
}

function b64url(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

/** Every positive sales scoring signal — score 100, "high_priority" — the same full list growthEngine.test.ts's own `makeQualifiedLead` helper uses. */
const ALL_POSITIVE_SALES_SIGNALS = [
  "operatingBusiness",
  "residentialService",
  "workingWebsite",
  "identifiableContact",
  "relevantEmail",
  "acceptsLeads",
  "onlineEstimateForm",
  "geographicFit",
  "strongProductFit",
];

// ---------------------------------------------------------------------------
// Hunter.io response mapping / failure modes
// ---------------------------------------------------------------------------

describe("hunterClient — Discover (company search)", () => {
  it("POSTs a JSON body (not a query string, and never a limit/offset -- confirmed live to be a premium-only feature) with the correct headquarters_location filter shape, maps the REAL response shape (data is directly the array), and slices to the caller's requested limit client-side", async () => {
    let receivedMethod: string | undefined;
    let receivedBody: Record<string, unknown> | undefined;
    const baseUrl = await listen(async (req, res) => {
      receivedMethod = req.method;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          data: [
            { domain: "abc-windows.example", organization: "ABC Window Cleaning", emails_count: { personal: 2, generic: 1, total: 3 } },
            { organization: "No Domain Co" }, // Missing domain -- must be filtered out, never a half-built candidate.
            { domain: "second-company.example", organization: "Second Co" }, // Must be excluded by the limit=1 slice below.
          ],
          meta: { results: 3 },
        }),
      );
    });
    process.env.HUNTER_API_KEY = "test-key";

    const result = await hunterDiscoverCompanies("window cleaning", "United States", 1, baseUrl);

    expect(receivedMethod).toBe("POST");
    expect(receivedBody).toEqual({ query: "window cleaning", headquarters_location: { include: [{ country: "US" }] } });
    expect(result.companies).toEqual([{ domain: "abc-windows.example", organization: "ABC Window Cleaning", emailsCount: { personal: 2, generic: 1, total: 3 } }]);
  });

  it("folds an unrecognized location into the free-text query instead of guessing a filter value", async () => {
    let receivedBody: Record<string, unknown> | undefined;
    const baseUrl = await listen(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: [] }));
    });
    process.env.HUNTER_API_KEY = "test-key";

    await hunterDiscoverCompanies("window cleaning", "Narnia", 10, baseUrl);
    expect(receivedBody).toEqual({ query: "window cleaning Narnia" });
  });

  it("throws a categorized provider-error on an unexpected response shape, never fabricating results", async () => {
    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: { nope: true } }));
    });
    process.env.HUNTER_API_KEY = "test-key";

    await expect(hunterDiscoverCompanies("window cleaning", undefined, 10, baseUrl)).rejects.toMatchObject({ category: "provider-error" });
  });

  it("maps a non-2xx response to a provider failure, not a crash", async () => {
    const baseUrl = await listen((req, res) => {
      res.statusCode = 500;
      res.end("internal error");
    });
    process.env.HUNTER_API_KEY = "test-key";

    await expect(hunterDiscoverCompanies("window cleaning", undefined, 10, baseUrl)).rejects.toBeInstanceOf(GrowthProviderError);
  });

  it("maps a 401/403 to a not-configured error (bad API key), distinct from a generic provider failure", async () => {
    const baseUrl = await listen((req, res) => {
      res.statusCode = 401;
      res.end("unauthorized");
    });
    process.env.HUNTER_API_KEY = "test-key";

    await expect(hunterDiscoverCompanies("window cleaning", undefined, 10, baseUrl)).rejects.toMatchObject({ category: "not-configured" });
  });
});

describe("hunterClient — Domain Search (contact discovery)", () => {
  it("maps Hunter's emails[] shape into HunterContact[], preserving position/seniority/department/confidence", async () => {
    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          data: {
            emails: [
              { value: "owner@abc-windows.example", first_name: "Dana", last_name: "Lee", position: "Owner", seniority: "executive", department: "management", type: "personal", confidence: 92 },
              { value: "info@abc-windows.example", type: "generic", confidence: 50 },
              { first_name: "No Value Here" }, // No email value -- must be dropped, never a half-built contact.
            ],
          },
        }),
      );
    });
    process.env.HUNTER_API_KEY = "test-key";

    const contacts = await hunterDomainSearch("abc-windows.example", 10, baseUrl);
    expect(contacts).toEqual([
      { email: "owner@abc-windows.example", firstName: "Dana", lastName: "Lee", position: "Owner", seniority: "executive", department: "management", type: "personal", confidence: 92 },
      { email: "info@abc-windows.example", firstName: undefined, lastName: undefined, position: undefined, seniority: undefined, department: undefined, type: "generic", confidence: 50 },
    ]);
  });
});

describe("hunterClient — Email Verifier + the conservative mapping into our verification states", () => {
  it("maps Hunter's own 'valid' status through the raw client", async () => {
    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: { status: "valid", score: 95 } }));
    });
    process.env.HUNTER_API_KEY = "test-key";
    const result = await hunterVerifyEmail("owner@abc-windows.example", baseUrl);
    expect(result.status).toBe("valid");
  });

  it("maps 'invalid' and 'disposable' to our 'invalid' (never sendable)", () => {
    expect(mapHunterStatus("invalid")).toBe("invalid");
    expect(mapHunterStatus("disposable")).toBe("invalid");
  });

  it("maps 'accept_all' and 'webmail' to our 'risky' (held for manual review, never auto-escalated to valid)", () => {
    expect(mapHunterStatus("accept_all")).toBe("risky");
    expect(mapHunterStatus("webmail")).toBe("risky");
  });

  it("maps Hunter's own 'unknown' to our 'unknown'", () => {
    expect(mapHunterStatus("unknown")).toBe("unknown");
  });

  it("maps 'valid' to our 'valid'", () => {
    expect(mapHunterStatus("valid")).toBe("valid");
  });
});

describe("hunterClient — missing credentials", () => {
  it("refuses with a not-configured error when HUNTER_API_KEY is unset, before ever making a request", async () => {
    let requested = false;
    const baseUrl = await listen((req, res) => {
      requested = true;
      res.end("{}");
    });
    delete process.env.HUNTER_API_KEY;
    await expect(hunterDomainSearch("abc-windows.example", 10, baseUrl)).rejects.toMatchObject({ category: "not-configured" });
    expect(requested).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Gmail outbound sending
// ---------------------------------------------------------------------------

async function createConnectedGmailSender(db: Awaited<ReturnType<typeof getDb>>, session: Awaited<ReturnType<typeof newAdmin>>["session"], email: string) {
  const account = await createGrowthSendingAccountAdmin(db, session, { provider: "gmail", displayName: "Growth Sender", email });
  await updateGrowthSendingAccountAdmin(db, session, account.id, { enabled: true, outboundEnabled: true });
  await credentialsRepo.upsertGrowthSendingAccountCredential(db, {
    sendingAccountId: account.id,
    provider: "gmail",
    encryptedRefreshToken: encryptGrowthCredential("fake-refresh-token"),
    scopes: ["gmail.send", "gmail.readonly"],
    connectedGoogleEmail: email,
    connectedByUserId: session.userId,
  });
  await credentialsRepo.cacheGrowthAccessToken(db, account.id, encryptGrowthCredential("fake-access-token"), new Date(Date.now() + 3_600_000).toISOString());
  return account;
}

/** Full eligible, claimed-and-ready-to-send touch — the real pipeline shape, built by hand rather than via the cron sweeps so each test controls exactly what it's proving. */
async function setupClaimedTouch(db: Awaited<ReturnType<typeof getDb>>, session: Awaited<ReturnType<typeof newAdmin>>["session"], senderEmail: string, leadEmail: string) {
  await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
  const account = await createConnectedGmailSender(db, session, senderEmail);
  const campaign = await createGrowthCampaignAdmin(db, session, {
    name: "Gmail Test Campaign",
    leadType: "sales",
    qualificationThreshold: 10,
    senderPool: [account.id],
    allowedDays: [0, 1, 2, 3, 4, 5, 6],
    sendWindowStart: "00:00",
    sendWindowEnd: "23:59",
  });
  const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Lead Co", email: leadEmail });
  await scoreGrowthLeadAdmin(db, session, lead.id, ALL_POSITIVE_SALES_SIGNALS);
  await upsertGrowthEmailVerification(db, leadEmail.toLowerCase(), "valid", "test");
  await setGlobalRolloutModeAdmin(db, session, "approval", "test setup");
  await setGrowthCampaignActiveAdmin(db, session, campaign.id, true);
  await setGrowthCampaignRolloutModeAdmin(db, session, campaign.id, "approval", "test setup");

  const touch = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi there", body: "Body text" });
  await touchesRepo.promoteGrowthTouchToQueued(db, touch!.id, account.id, new Date().toISOString());
  const workerId = `test-worker-${Math.random()}`;
  const [claimed] = await touchesRepo.claimDueGrowthTouches(db, workerId, 1);
  return { account, campaign, lead, touch: claimed!, workerId };
}

describe("Gmail outbound sending — happy path, failure, and idempotency", () => {
  it("sends successfully and persists the real provider message/thread ids", async () => {
    let requestCount = 0;
    const baseUrl = await listen((req, res) => {
      requestCount += 1;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "msg_abc", threadId: "thread_abc" }));
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const { touch, workerId } = await setupClaimedTouch(db, session, "growth@tallyvis-outreach.example", "prospect@example.com");

    const outcome = await sendClaimedGrowthTouch(db, touch.id, workerId);
    expect(outcome).toBe("sent");
    expect(requestCount).toBe(1);

    const sent = await touchesRepo.getGrowthTouchById(db, touch.id);
    expect(sent?.status).toBe("sent");
    expect(sent?.providerMessageId).toBe("msg_abc");
    expect(sent?.providerThreadId).toBe("thread_abc");
  });

  it("maps a Gmail failure response to a failed touch, never throwing out of the sweep", async () => {
    const baseUrl = await listen((req, res) => {
      res.statusCode = 500;
      res.end("internal error");
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const { touch, workerId } = await setupClaimedTouch(db, session, "growth@tallyvis-outreach.example", "prospect2@example.com");

    const outcome = await sendClaimedGrowthTouch(db, touch.id, workerId);
    expect(outcome).toBe("failed");
    const failed = await touchesRepo.getGrowthTouchById(db, touch.id);
    expect(failed?.status).toBe("failed");
  });

  it("is idempotent — calling sendClaimedGrowthTouch twice for the same touch only ever sends once", async () => {
    let requestCount = 0;
    const baseUrl = await listen((req, res) => {
      requestCount += 1;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "msg_once", threadId: "thread_once" }));
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const { touch, workerId } = await setupClaimedTouch(db, session, "growth@tallyvis-outreach.example", "prospect3@example.com");

    const first = await sendClaimedGrowthTouch(db, touch.id, workerId);
    const second = await sendClaimedGrowthTouch(db, touch.id, workerId);

    expect(first).toBe("sent");
    expect(second).toBe("skipped");
    expect(requestCount).toBe(1);
  });

  it("refuses with a not-configured error when no Gmail credential is connected for the sending account, before any network call", async () => {
    let requested = false;
    const baseUrl = await listen((req, res) => {
      requested = true;
      res.end("{}");
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const account = await createGrowthSendingAccountAdmin(db, session, { provider: "gmail", displayName: "Unconnected", email: "unconnected@example.com" });

    const message: GrowthOutboundMessage = {
      sendingAccountId: account.id,
      fromEmail: account.email,
      to: "someone@example.com",
      subject: "Hi",
      text: "Body",
      messageIdHeader: "<test@mail.tallyvis-growth.internal>",
    };
    await expect(sendGrowthOutboundEmail(db, message)).rejects.toMatchObject({ category: "not-configured" });
    expect(requested).toBe(false);
  });

  it("refuses to send when the connected Gmail account doesn't match the sending account's configured address (unauthorized sender)", async () => {
    let requested = false;
    const baseUrl = await listen((req, res) => {
      requested = true;
      res.end("{}");
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const account = await createGrowthSendingAccountAdmin(db, session, { provider: "gmail", displayName: "Mismatched", email: "configured@example.com" });
    await updateGrowthSendingAccountAdmin(db, session, account.id, { enabled: true, outboundEnabled: true });
    await credentialsRepo.upsertGrowthSendingAccountCredential(db, {
      sendingAccountId: account.id,
      provider: "gmail",
      encryptedRefreshToken: encryptGrowthCredential("fake-refresh-token"),
      scopes: ["gmail.send"],
      connectedGoogleEmail: "someone-else@gmail.com",
      connectedByUserId: session.userId,
    });
    await credentialsRepo.cacheGrowthAccessToken(db, account.id, encryptGrowthCredential("fake-access-token"), new Date(Date.now() + 3_600_000).toISOString());

    const message: GrowthOutboundMessage = {
      sendingAccountId: account.id,
      fromEmail: account.email,
      to: "someone@example.com",
      subject: "Hi",
      text: "Body",
      messageIdHeader: "<test2@mail.tallyvis-growth.internal>",
    };
    await expect(sendGrowthOutboundEmail(db, message)).rejects.toMatchObject({ category: "not-configured" });
    expect(requested).toBe(false);
  });
});

describe("Shadow mode and Approval mode gating (Phase 2, real Gmail provider configured)", () => {
  it("Shadow mode still refuses to send even if a touch is somehow already queued/claimed and a real Gmail provider is configured", async () => {
    let requested = false;
    const baseUrl = await listen((req, res) => {
      requested = true;
      res.end(JSON.stringify({ id: "x", threadId: "y" }));
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    const { touch, workerId } = await setupClaimedTouch(db, session, "growth@tallyvis-outreach.example", "prospect4@example.com");
    // setupClaimedTouch leaves rollout mode at "approval" -- force it back
    // to the default "shadow" to prove the gate still applies even to an
    // already-claimed touch (defense-in-depth: evaluateOutboundEligibility
    // is re-checked immediately before every send, not just at queue time).
    await setGlobalRolloutModeAdmin(db, session, "shadow", "testing shadow re-check");

    const outcome = await sendClaimedGrowthTouch(db, touch.id, workerId);
    expect(outcome).toBe("skipped");
    expect(requested).toBe(false);
    const after = await touchesRepo.getGrowthTouchById(db, touch.id);
    expect(after?.status).toBe("canceled");
  });

  it("Approval mode lets an admin explicitly approve-and-send an eligible drafted touch, using the real Gmail provider", async () => {
    let requestCount = 0;
    const baseUrl = await listen((req, res) => {
      requestCount += 1;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "msg_approved", threadId: "thread_approved" }));
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.GROWTH_OUTBOUND_PROVIDER = "gmail";

    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const account = await createConnectedGmailSender(db, session, "growth@tallyvis-outreach.example");
    const campaign = await createGrowthCampaignAdmin(db, session, {
      name: "Approval Campaign",
      leadType: "sales",
      qualificationThreshold: 10,
      senderPool: [account.id],
      allowedDays: [0, 1, 2, 3, 4, 5, 6],
      sendWindowStart: "00:00",
      sendWindowEnd: "23:59",
    });
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Approval Lead Co", email: "approval-prospect@example.com" });
    await scoreGrowthLeadAdmin(db, session, lead.id, ALL_POSITIVE_SALES_SIGNALS);
    await upsertGrowthEmailVerification(db, "approval-prospect@example.com", "valid", "test");
    await setGlobalRolloutModeAdmin(db, session, "approval", "test setup");
    await setGrowthCampaignActiveAdmin(db, session, campaign.id, true);
    await setGrowthCampaignRolloutModeAdmin(db, session, campaign.id, "approval", "test setup");

    const touch = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
    expect(touch?.status).toBe("drafted"); // Approval mode never auto-promotes -- it stays drafted until an admin acts.

    await approveAndSendGrowthTouchAdmin(db, session, touch!.id, account.id);

    expect(requestCount).toBe(1);
    const afterApproval = await touchesRepo.getGrowthTouchById(db, touch!.id);
    expect(afterApproval?.status).toBe("sent");
  });

  it("the approve action itself is refused while rollout mode is Shadow — it is never a bypass of the one eligibility gate", async () => {
    const { db, session } = await newAdmin();
    await setGrowthComplianceSettingsAdmin(db, session, { mailingAddressLine1: "1 Main St", city: "Tampa", state: "FL", postalCode: "33602", country: "US" });
    const account = await createConnectedGmailSender(db, session, "growth2@tallyvis-outreach.example");
    const campaign = await createGrowthCampaignAdmin(db, session, { name: "Shadow Approval Campaign", leadType: "sales", qualificationThreshold: 10, senderPool: [account.id] });
    const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Shadow Lead Co", email: "shadow-prospect@example.com" });
    await scoreGrowthLeadAdmin(db, session, lead.id, ["relevantEmail"]);
    await upsertGrowthEmailVerification(db, "shadow-prospect@example.com", "valid", "test");
    // Rollout mode left at its default: "shadow".

    const touch = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
    await expect(approveAndSendGrowthTouchAdmin(db, session, touch!.id, account.id)).rejects.toThrow(/shadow/i);
  });
});

// ---------------------------------------------------------------------------
// Gmail reply detection / bounce heuristic
// ---------------------------------------------------------------------------

function gmailMessage(id: string, threadId: string, from: string, subject: string, bodyText: string) {
  return {
    id,
    threadId,
    payload: {
      headers: [
        { name: "From", value: from },
        { name: "Subject", value: subject },
      ],
      mimeType: "text/plain",
      body: { data: b64url(bodyText) },
    },
  };
}

async function setupSentThread(db: Awaited<ReturnType<typeof getDb>>, session: Awaited<ReturnType<typeof newAdmin>>["session"], senderEmail: string, leadEmail: string, threadId: string) {
  const account = await createConnectedGmailSender(db, session, senderEmail);
  const campaign = await createGrowthCampaignAdmin(db, session, { name: "Reply Test Campaign", leadType: "sales" });
  const lead = await createGrowthLeadAdmin(db, session, { leadType: "sales", companyName: "Reply Lead Co", email: leadEmail });
  const touch = await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 1, subject: "Hi", body: "Body" });
  await touchesRepo.promoteGrowthTouchToQueued(db, touch!.id, account.id, new Date().toISOString());
  await touchesRepo.markGrowthTouchSent(db, touch!.id, "msg_sent_1", threadId);
  return { account, campaign, lead, touch: touch! };
}

describe("Gmail reply detection — matching and stop-on-reply", () => {
  it("matches a genuine reply to the correct lead/campaign/touch/sending account/thread, records it, and stops all automation", async () => {
    const { db, session } = await newAdmin();
    const { account, campaign, lead, touch } = await setupSentThread(db, session, "replies@tallyvis-outreach.example", "replier@example.com", "thread_reply_1");
    // A second, still-pending touch that must be canceled once the reply lands.
    await touchesRepo.createGrowthTouchIfAbsent(db, { leadId: lead.id, campaignId: campaign.id, touchNumber: 2, subject: "Follow up", body: "Body 2" });

    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: "thread_reply_1",
          messages: [
            gmailMessage("msg_sent_1", "thread_reply_1", `Growth <${account.email}>`, "Quick question", "our outreach"),
            gmailMessage("msg_reply_1", "thread_reply_1", `Replier <replier@example.com>`, "Re: Quick question", "Please unsubscribe me from this list"),
          ],
        }),
      );
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.INBOUND_REPLY_PROVIDER = "gmail";

    const results = await pollGmailForRepliesAndBounces(db);
    expect(results).toEqual([{ threadId: "thread_reply_1", kind: "reply", leadId: lead.id }]);

    const replies = await repliesRepo.listGrowthRepliesByLeadId(db, lead.id);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.campaignId).toBe(campaign.id);
    expect(replies[0]?.matchedTouchId).toBe(touch.id);
    expect(replies[0]?.sendingAccountId).toBe(account.id);
    expect(replies[0]?.providerThreadId).toBe("thread_reply_1");
    expect(replies[0]?.providerMessageId).toBe("msg_reply_1");
    expect(replies[0]?.category).toBe("unsubscribe");
    expect(replies[0]?.classifiedBy).toBe("heuristic");

    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.status).toBe("unsubscribed");
    const touches = await touchesRepo.listGrowthTouchesByLeadId(db, lead.id);
    expect(touches.find((t) => t.touchNumber === 2)?.status).toBe("canceled");
  });

  it("is idempotent — polling the same already-replied thread again never creates a second growth_replies row", async () => {
    const { db, session } = await newAdmin();
    const { account, lead } = await setupSentThread(db, session, "replies2@tallyvis-outreach.example", "replier2@example.com", "thread_reply_2");

    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: "thread_reply_2",
          messages: [
            gmailMessage("msg_sent_2", "thread_reply_2", `Growth <${account.email}>`, "Quick question", "our outreach"),
            gmailMessage("msg_reply_2", "thread_reply_2", `Replier <replier2@example.com>`, "Re: Quick question", "Sounds good, tell me more"),
          ],
        }),
      );
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.INBOUND_REPLY_PROVIDER = "gmail";

    await pollGmailForRepliesAndBounces(db);
    const secondPoll = await pollGmailForRepliesAndBounces(db);
    // The thread already has a recorded reply, so the second poll must
    // skip it outright (never re-fetch the thread at all).
    expect(secondPoll).toEqual([]);

    const replies = await repliesRepo.listGrowthRepliesByLeadId(db, lead.id);
    expect(replies).toHaveLength(1);
  });

  it("does not treat our own sent message as a reply when nothing new has arrived in the thread yet", async () => {
    const { db, session } = await newAdmin();
    const { account, lead } = await setupSentThread(db, session, "replies3@tallyvis-outreach.example", "replier3@example.com", "thread_reply_3");

    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "thread_reply_3", messages: [gmailMessage("msg_sent_3", "thread_reply_3", `Growth <${account.email}>`, "Quick question", "our outreach")] }));
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.INBOUND_REPLY_PROVIDER = "gmail";

    const results = await pollGmailForRepliesAndBounces(db);
    expect(results).toEqual([{ threadId: "thread_reply_3", kind: "skipped" }]);
    expect(await repliesRepo.listGrowthRepliesByLeadId(db, lead.id)).toHaveLength(0);
  });
});

describe("Gmail hard-bounce heuristic", () => {
  it("suppresses immediately on a clear mailer-daemon bounce notification", async () => {
    const { db, session } = await newAdmin();
    const { lead } = await setupSentThread(db, session, "bounce1@tallyvis-outreach.example", "bounced-recipient@example.com", "thread_bounce_1");

    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: "thread_bounce_1",
          messages: [
            gmailMessage("msg_sent_b1", "thread_bounce_1", "Growth <bounce1@tallyvis-outreach.example>", "Quick question", "our outreach"),
            gmailMessage("msg_bounce_1", "thread_bounce_1", "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", "Delivery Status Notification (Failure)", "Address not found"),
          ],
        }),
      );
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.INBOUND_REPLY_PROVIDER = "gmail";

    const results = await pollGmailForRepliesAndBounces(db);
    expect(results).toEqual([{ threadId: "thread_bounce_1", kind: "bounce", leadId: lead.id }]);

    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.status).toBe("bounced");
    // A bounce is never logged as a reply.
    expect(await repliesRepo.listGrowthRepliesByLeadId(db, lead.id)).toHaveLength(0);
  });

  it("does NOT treat an ambiguous message (bounce-like subject, but from the real lead's own address) as a bounce", async () => {
    const { db, session } = await newAdmin();
    const { lead } = await setupSentThread(db, session, "bounce2@tallyvis-outreach.example", "real-person@example.com", "thread_bounce_2");

    const baseUrl = await listen((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          id: "thread_bounce_2",
          messages: [
            gmailMessage("msg_sent_b2", "thread_bounce_2", "Growth <bounce2@tallyvis-outreach.example>", "Quick question", "our outreach"),
            // Subject happens to mention delivery/failure, but the SENDER
            // is the real lead's own address, not a mailer-daemon-style
            // one -- per spec, an ambiguous signal must never be inferred
            // as a bounce.
            gmailMessage("msg_reply_b2", "thread_bounce_2", "Real Person <real-person@example.com>", "Re: Mail delivery failed on my end yesterday, sorry!", "Anyway yes I am interested, tell me more"),
          ],
        }),
      );
    });
    process.env.GMAIL_API_BASE_URL = baseUrl;
    process.env.INBOUND_REPLY_PROVIDER = "gmail";

    const results = await pollGmailForRepliesAndBounces(db);
    expect(results).toEqual([{ threadId: "thread_bounce_2", kind: "reply", leadId: lead.id }]);

    const updatedLead = await leadsRepo.getGrowthLeadById(db, lead.id);
    expect(updatedLead?.status).toBe("replied"); // NOT "bounced", and NOT suppressed.
    const replies = await repliesRepo.listGrowthRepliesByLeadId(db, lead.id);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.category).toBe("interested");
  });
});

// ---------------------------------------------------------------------------
// Regression: transactional email stays completely untouched
// ---------------------------------------------------------------------------

describe("Growth Engine outbound stays structurally separate from transactional email", () => {
  it("none of the Phase 2 Gmail/Hunter provider files import anything from services/api's transactional notifications/ package", () => {
    const filesToCheck = [
      "../growthProviders/outboundSending.ts",
      "../growthProviders/googleOAuthClient.ts",
      "../growthProviders/hunterClient.ts",
      "../services/growthGmailReplies.ts",
      "../services/growthGmailConnection.ts",
    ];
    for (const relativePath of filesToCheck) {
      const absolutePath = join(__dirname, relativePath);
      const contents = readFileSync(absolutePath, "utf8");
      expect(contents).not.toMatch(/from ["'].*notifications/);
    }
  });
});
