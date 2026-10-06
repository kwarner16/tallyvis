import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Autonomous Growth Engine — evidence-grounded qualification (see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md).
 *
 * `growthWebsiteFetch.test.ts` exercises the real, un-mocked
 * `fetchSafePublicPage` for literal-hostname and unresolvable-hostname
 * SSRF cases, and the real HTTP mechanics via a pinned-address test seam
 * that deliberately skips address validation. The scenarios below need a
 * mocked `node:dns` instead, because they depend on a hostname's
 * RESOLVED address (a mix of public and private answers, an IPv6-only
 * private answer, or a redirect target that resolves to a private
 * address) rather than the hostname string itself or a real reachable
 * server. `node:http`/`node:https` are also mocked in this file so the
 * redirect-target case can give the FIRST hop a "safe" resolved address
 * without needing anything real to actually be reachable there — no
 * test in this file ever needs the transport layer to do real I/O,
 * because every scenario here is refused by address validation before
 * (or, for the redirect case, immediately after one fake response)
 * `fetchOnce` would otherwise open a socket. `growthWebsiteFetch.test.ts`'s
 * own tests of the real resolver and real HTTP mechanics are untouched —
 * these mocks apply only within this file.
 */

const requestCalls: string[] = [];

function makeFakeRequest(onRequest: (hostname: string) => { status: number; headers: Record<string, string> }) {
  return vi.fn((options: { hostname: string }, callback: (res: EventEmitter & { statusCode: number; headers: Record<string, string> }) => void) => {
    requestCalls.push(options.hostname);
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
    req.destroy = () => {};
    req.end = () => {
      queueMicrotask(() => {
        const { status, headers } = onRequest(options.hostname);
        const res = Object.assign(new EventEmitter(), { statusCode: status, headers });
        callback(res as never);
        queueMicrotask(() => res.emit("end"));
      });
    };
    return req;
  });
}

let fakeRequestImpl: ReturnType<typeof makeFakeRequest> = makeFakeRequest(() => {
  throw new Error("fetchOnce should never be reached in this test -- address validation should have refused first.");
});

vi.mock("node:dns", () => ({ promises: { lookup: vi.fn() } }));
vi.mock("node:http", () => ({ request: vi.fn((...args: unknown[]) => fakeRequestImpl(...(args as Parameters<typeof fakeRequestImpl>))) }));
vi.mock("node:https", () => ({ request: vi.fn((...args: unknown[]) => fakeRequestImpl(...(args as Parameters<typeof fakeRequestImpl>))) }));

const { fetchSafePublicPage } = await import("../growthProviders/websiteFetch");
const dns = await import("node:dns");
const mockedLookup = vi.mocked(dns.promises.lookup);

afterEach(() => {
  mockedLookup.mockReset();
  requestCalls.length = 0;
  fakeRequestImpl = makeFakeRequest(() => {
    throw new Error("fetchOnce should never be reached in this test -- address validation should have refused first.");
  });
});

describe("fetchSafePublicPage -- DNS-resolution-dependent SSRF cases (mocked node:dns)", () => {
  it("refuses a hostname that resolves to a mix of public and private addresses, rather than picking the public one", async () => {
    mockedLookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ] as never);
    await expect(fetchSafePublicPage("https://mixed-answers.example.com/")).rejects.toMatchObject({ category: "invalid-input" });
    expect(requestCalls).toHaveLength(0);
  });

  it("refuses a hostname whose only answer is a private IPv6 address", async () => {
    mockedLookup.mockResolvedValue([{ address: "fd12:3456::1", family: 6 }] as never);
    await expect(fetchSafePublicPage("https://ipv6-private.example.com/")).rejects.toMatchObject({ category: "invalid-input" });
    expect(requestCalls).toHaveLength(0);
  });

  it("refuses a hostname whose only answer is IPv6 link-local", async () => {
    mockedLookup.mockResolvedValue([{ address: "fe80::1", family: 6 }] as never);
    await expect(fetchSafePublicPage("https://ipv6-linklocal.example.com/")).rejects.toMatchObject({ category: "invalid-input" });
    expect(requestCalls).toHaveLength(0);
  });

  it("never issues a second request to a redirect target once its resolved address is found to be private", async () => {
    mockedLookup.mockImplementation(async (hostname: string) => {
      if (hostname === "public-start.example.com") return [{ address: "93.184.216.34", family: 4 }] as never;
      if (hostname === "internal-target.example.com") return [{ address: "10.0.0.9", family: 4 }] as never;
      throw new Error(`unexpected hostname in test: ${hostname}`);
    });
    fakeRequestImpl = makeFakeRequest(() => ({ status: 302, headers: { location: "https://internal-target.example.com/" } }));

    await expect(fetchSafePublicPage("https://public-start.example.com/")).rejects.toMatchObject({ category: "invalid-input" });
    // Exactly one request was ever made (the first hop) -- the redirect
    // target was refused by address validation before any second
    // request/socket was opened.
    expect(requestCalls).toEqual(["public-start.example.com"]);
  });
});
