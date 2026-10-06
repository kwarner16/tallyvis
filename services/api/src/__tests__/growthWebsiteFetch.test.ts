import { createServer } from "node:http";
import type { RequestListener, Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  fetchSafePublicPage,
  fetchPageAtPinnedAddressForTests,
  extractPageText,
  extractSameOriginLinks,
  pickResearchLinks,
  isPrivateIPv4,
  isPrivateIPv6,
} from "../growthProviders/websiteFetch";
import { GrowthProviderError } from "../growthProviders/types";

/**
 * Autonomous Growth Engine — evidence-grounded qualification (see
 * docs/decisions/0048-growth-engine-evidence-grounded-qualification.md).
 *
 * The SSRF protection (private/loopback/internal-address rejection) is
 * tested directly against the real, un-bypassed `fetchSafePublicPage` —
 * no mocking needed, since a real local fixture server genuinely IS on
 * a loopback address, which is exactly what must be refused.
 *
 * The HTTP mechanics (successful retrieval, redirects, content-type
 * filtering, size limits, timeouts) are tested via
 * `fetchPageAtPinnedAddressForTests`, which deliberately skips address
 * validation — see that function's own comment for why a real fixture
 * server can't otherwise be used to test this. No test in this file
 * disables or weakens `fetchSafePublicPage`'s own validation.
 */

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

function listen(handler: RequestListener): Promise<{ url: string; port: number }> {
  return new Promise((resolve) => {
    server = createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({ url: `http://127.0.0.1:${port}`, port });
    });
  });
}

describe("isPrivateIPv4", () => {
  it.each([
    ["10.0.0.1", true],
    ["10.255.255.255", true],
    ["127.0.0.1", true],
    ["169.254.1.1", true],
    ["172.16.0.1", true],
    ["172.31.255.255", true],
    ["172.32.0.1", false],
    ["192.168.1.1", true],
    ["192.168.0.0", true],
    ["100.64.0.1", true],
    ["0.0.0.0", true],
    ["198.51.100.5", true],
    ["203.0.113.5", true],
    ["224.0.0.1", true],
    ["255.255.255.255", true],
    ["8.8.8.8", false],
    ["93.184.216.34", false],
    ["1.1.1.1", false],
    ["172.15.255.255", false],
    ["172.33.0.0", false],
    ["not-an-ip", true],
  ])("classifies %s as private=%s", (ip, expected) => {
    expect(isPrivateIPv4(ip)).toBe(expected);
  });
});

describe("isPrivateIPv6", () => {
  it.each([
    ["::1", true],
    ["::", true],
    ["fe80::1", true],
    ["fc00::1", true],
    ["fd12:3456::1", true],
    ["::ffff:10.0.0.1", true],
    ["::ffff:8.8.8.8", false],
    ["2001:4860:4860::8888", false],
  ])("classifies %s as private=%s", (ip, expected) => {
    expect(isPrivateIPv6(ip)).toBe(expected);
  });
});

describe("fetchSafePublicPage -- SSRF protection (real, un-bypassed)", () => {
  it("refuses a loopback-address target even though the server is real and listening", async () => {
    const { url } = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html>hi</html>");
    });
    await expect(fetchSafePublicPage(url)).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("refuses the literal hostname 'localhost' without ever attempting a connection", async () => {
    await expect(fetchSafePublicPage("http://localhost:1/")).rejects.toMatchObject({ category: "invalid-input" });
  });

  it.each([".localhost", ".local", ".internal"])("refuses a hostname ending in %s", async (suffix) => {
    await expect(fetchSafePublicPage(`http://my-service${suffix}/`)).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("refuses a non-http(s) protocol", async () => {
    await expect(fetchSafePublicPage("ftp://example.com/")).rejects.toMatchObject({ category: "invalid-input" });
    await expect(fetchSafePublicPage("file:///etc/passwd")).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("refuses an unresolvable hostname", async () => {
    await expect(fetchSafePublicPage("http://this-domain-should-never-exist-tallyvis-test.invalid/")).rejects.toBeInstanceOf(GrowthProviderError);
  });
});

describe("fetchPageAtPinnedAddressForTests -- HTTP mechanics", () => {
  it("successfully retrieves a normal HTML page", async () => {
    const { url } = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<html><body><h1>Acme Window Cleaning</h1></body></html>");
    });
    const result = await fetchPageAtPinnedAddressForTests(url, "127.0.0.1", 4);
    expect(result.status).toBe(200);
    expect(result.body).toContain("Acme Window Cleaning");
  });

  /**
   * Regression test for a real bug caught only by an actual manual
   * controlled run against real company domains (see the Phase 2.5
   * recovery report), never by any test using a literal-IP URL like the
   * one above: Node's `net.Socket.connect` only ever invokes a custom
   * `lookup` option at all when the request's `hostname` is NOT already
   * a literal IP address -- every other test in this file targets
   * `127.0.0.1` directly, so Node skips calling `lookup()` entirely and
   * never exercises it. Node also always calls it with `{ all: true }`,
   * which requires the callback to receive an ARRAY of addresses, not a
   * single `(address, family)` pair -- a version of the pinning hook
   * that only implemented the single-address form made EVERY real fetch
   * fail with "Invalid IP address: undefined". Using a non-IP hostname
   * here (never actually resolved -- the custom `lookup` hook answers
   * for it directly) is what forces Node to actually call `lookup()`.
   */
  it("pins the connection correctly even when the request hostname is a real (non-IP) hostname, not a literal IP", async () => {
    const { port } = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html>pinned via a real hostname lookup</html>");
    });
    const result = await fetchPageAtPinnedAddressForTests(`http://this-hostname-is-never-actually-resolved.invalid:${port}/`, "127.0.0.1", 4);
    expect(result.status).toBe(200);
    expect(result.body).toContain("pinned via a real hostname lookup");
  });

  it("follows a redirect to its target", async () => {
    const { url, port } = await listen((req, res) => {
      if (req.url === "/old") {
        res.writeHead(302, { Location: `http://127.0.0.1:${port}/new` });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html>the new page</html>");
    });
    const result = await fetchPageAtPinnedAddressForTests(`${url}/old`, "127.0.0.1", 4);
    expect(result.finalUrl).toBe(`${url}/new`);
    expect(result.body).toContain("the new page");
  });

  it("refuses once redirects exceed the maximum", async () => {
    const { url } = await listen((req, res) => {
      const n = Number(req.url?.replace("/", "")) || 0;
      res.writeHead(302, { Location: `/${n + 1}` });
      res.end();
    });
    await expect(fetchPageAtPinnedAddressForTests(`${url}/0`, "127.0.0.1", 4, 2)).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("refuses an unsupported content type without reading the body", async () => {
    const { url } = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/pdf" });
      res.end("%PDF-1.4 fake binary content");
    });
    await expect(fetchPageAtPinnedAddressForTests(url, "127.0.0.1", 4)).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("refuses once the response exceeds the maximum allowed size", async () => {
    const { url } = await listen((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      const chunk = "x".repeat(1_000_000);
      for (let i = 0; i < 5; i++) res.write(chunk);
      res.end();
    });
    await expect(fetchPageAtPinnedAddressForTests(url, "127.0.0.1", 4)).rejects.toMatchObject({ category: "invalid-input" });
  });

  it("times out against a server that never responds", async () => {
    const { url } = await listen(() => {
      // Never calls res.end() -- simulates a hung server.
    });
    await expect(fetchPageAtPinnedAddressForTests(url, "127.0.0.1", 4)).rejects.toBeInstanceOf(GrowthProviderError);
  }, 10_000);

  it("surfaces a non-2xx status as a provider error", async () => {
    const { url } = await listen((_req, res) => {
      res.writeHead(500, { "Content-Type": "text/html" });
      res.end("<html>oops</html>");
    });
    await expect(fetchPageAtPinnedAddressForTests(url, "127.0.0.1", 4)).rejects.toMatchObject({ category: "provider-error" });
  });
});

describe("extractPageText", () => {
  it("strips tags, scripts, styles, and comments down to readable text", () => {
    const html = `
      <html><head><style>.x{color:red}</style><script>alert(1)</script></head>
      <body><!-- comment --><h1>Acme Window Cleaning</h1><p>We serve&nbsp;Austin,&nbsp;TX.</p></body></html>
    `;
    const text = extractPageText(html, 1000);
    expect(text).toContain("Acme Window Cleaning");
    expect(text).toContain("We serve Austin, TX.");
    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain("color:red");
  });

  it("truncates to maxChars", () => {
    const text = extractPageText("<p>" + "a".repeat(100) + "</p>", 10);
    expect(text.length).toBe(10);
  });
});

describe("extractSameOriginLinks / pickResearchLinks", () => {
  const base = new URL("https://example.com/");
  const html = `
    <a href="/about-us">About Us</a>
    <a href="/services">Our Services</a>
    <a href="https://example.com/contact">Contact</a>
    <a href="https://facebook.com/example">Follow us on Facebook</a>
    <a href="/get-a-quote">Get a Free Quote</a>
  `;

  it("keeps only same-origin links", () => {
    const links = extractSameOriginLinks(html, base, 50);
    expect(links.some((l) => l.href.includes("facebook.com"))).toBe(false);
    expect(links.some((l) => l.href === "https://example.com/about-us")).toBe(true);
  });

  it("picks at most one link per category, bounded by maxCount", () => {
    const links = extractSameOriginLinks(html, base, 50);
    const picked = pickResearchLinks(links, 4);
    expect(picked).toContain("https://example.com/about-us");
    expect(picked).toContain("https://example.com/services");
    expect(picked).toContain("https://example.com/contact");
    expect(picked).toContain("https://example.com/get-a-quote");
    expect(picked.length).toBeLessThanOrEqual(4);
  });

  it("respects a smaller maxCount", () => {
    const links = extractSameOriginLinks(html, base, 50);
    const picked = pickResearchLinks(links, 2);
    expect(picked.length).toBe(2);
  });
});
