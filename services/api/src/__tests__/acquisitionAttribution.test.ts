import { describe, expect, it } from "vitest";
import { classifySource, sanitizeField } from "../services/acquisitionAttribution";

describe("sanitizeField", () => {
  it("trims whitespace", () => {
    expect(sanitizeField("  google  ")).toBe("google");
  });

  it("turns empty/whitespace-only input into undefined", () => {
    expect(sanitizeField("")).toBeUndefined();
    expect(sanitizeField("   ")).toBeUndefined();
    expect(sanitizeField(undefined)).toBeUndefined();
  });

  it("bounds length so no unbounded value can be persisted", () => {
    const huge = "x".repeat(10_000);
    const result = sanitizeField(huge);
    expect(result).toBeDefined();
    expect(result!.length).toBeLessThanOrEqual(120);
  });

  it("does not attempt to strip HTML/script content — callers never render this as markup, so this is bounds-only sanitization, not escaping", () => {
    const value = sanitizeField("<script>alert(1)</script>");
    expect(value).toBe("<script>alert(1)</script>");
  });
});

describe("classifySource", () => {
  it("prefers an explicit utm_source over any referrer, lowercased", () => {
    expect(classifySource({ utmSource: "Creator-Outreach", referrerHost: "google.com" })).toBe("creator-outreach");
  });

  it("classifies a known search engine referrer as organic_search", () => {
    expect(classifySource({ referrerHost: "www.google.com" })).toBe("organic_search");
    expect(classifySource({ referrerHost: "bing.com" })).toBe("organic_search");
    expect(classifySource({ referrerHost: "duckduckgo.com" })).toBe("organic_search");
  });

  it("classifies any other referrer as a generic referral", () => {
    expect(classifySource({ referrerHost: "news.ycombinator.com" })).toBe("referral");
  });

  it("classifies no signal at all as direct", () => {
    expect(classifySource({})).toBe("direct");
  });
});
