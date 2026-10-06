import { describe, expect, it } from "vitest";
import { APP_URL } from "../urls";
import {
  FIRST_TOUCH_STORAGE_KEY,
  appendAttributionParams,
  isAppOriginLink,
  loadOrCaptureFirstTouch,
  readCurrentPageSignals,
  type FirstTouchRecord,
  type KeyValueStore,
} from "../attribution";

/** A plain in-memory stand-in for `localStorage` — see KeyValueStore's own comment for why this is deliberately not a browser test. */
function fakeStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = { ...initial };
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("readCurrentPageSignals", () => {
  it("extracts UTM params from the query string", () => {
    const signals = readCurrentPageSignals({
      search: "?utm_source=newsletter&utm_medium=email&utm_campaign=fall-promo",
      referrer: "",
      pathname: "/tools/window-cleaning-estimate-calculator",
      ownHostnames: ["tallyvis.com"],
    });
    expect(signals.utmSource).toBe("newsletter");
    expect(signals.utmMedium).toBe("email");
    expect(signals.utmCampaign).toBe("fall-promo");
    expect(signals.landingPath).toBe("/tools/window-cleaning-estimate-calculator");
  });

  it("extracts only the hostname from a cross-site referrer", () => {
    const signals = readCurrentPageSignals({
      search: "",
      referrer: "https://www.google.com/search?q=window+cleaning+estimator",
      pathname: "/",
      ownHostnames: ["tallyvis.com"],
    });
    expect(signals.referrerHost).toBe("www.google.com");
  });

  it("does not record a same-site referrer (internal navigation isn't a new acquisition touch)", () => {
    const signals = readCurrentPageSignals({
      search: "",
      referrer: "https://tallyvis.com/guides",
      pathname: "/ai-window-cleaning-estimator",
      ownHostnames: ["tallyvis.com"],
    });
    expect(signals.referrerHost).toBeUndefined();
  });

  it("tolerates a malformed referrer without throwing", () => {
    const signals = readCurrentPageSignals({
      search: "",
      referrer: "not a url",
      pathname: "/",
      ownHostnames: ["tallyvis.com"],
    });
    expect(signals.referrerHost).toBeUndefined();
  });

  it("bounds an absurdly long UTM value", () => {
    const signals = readCurrentPageSignals({
      search: `?utm_campaign=${"x".repeat(5000)}`,
      referrer: "",
      pathname: "/",
      ownHostnames: ["tallyvis.com"],
    });
    expect(signals.utmCampaign?.length).toBeLessThanOrEqual(120);
  });
});

describe("loadOrCaptureFirstTouch", () => {
  const organic: FirstTouchRecord = {
    referrerHost: "google.com",
    landingPath: "/tools/window-cleaning-estimate-calculator",
    firstTouchAt: "2026-01-01T00:00:00.000Z",
  };
  const directLater: FirstTouchRecord = {
    landingPath: "/ai-window-cleaning-estimator",
    firstTouchAt: "2026-02-01T00:00:00.000Z",
  };

  it("captures the first record when nothing is stored yet", () => {
    const store = fakeStore();
    const result = loadOrCaptureFirstTouch(store, organic);
    expect(result).toEqual(organic);
    expect(store.getItem(FIRST_TOUCH_STORAGE_KEY)).toBe(JSON.stringify(organic));
  });

  it("never overwrites an existing first touch with a later one — first touch wins", () => {
    const store = fakeStore({ [FIRST_TOUCH_STORAGE_KEY]: JSON.stringify(organic) });
    const result = loadOrCaptureFirstTouch(store, directLater);
    expect(result).toEqual(organic);
  });

  it("a later direct visit does not clobber an earlier meaningful source", () => {
    const store = fakeStore({ [FIRST_TOUCH_STORAGE_KEY]: JSON.stringify(organic) });
    loadOrCaptureFirstTouch(store, directLater);
    expect(store.getItem(FIRST_TOUCH_STORAGE_KEY)).toBe(JSON.stringify(organic));
  });

  it("recaptures if the stored value is corrupted/unparseable", () => {
    const store = fakeStore({ [FIRST_TOUCH_STORAGE_KEY]: "{not json" });
    const result = loadOrCaptureFirstTouch(store, directLater);
    expect(result).toEqual(directLater);
  });
});

describe("appendAttributionParams", () => {
  const record: FirstTouchRecord = {
    utmSource: "newsletter",
    referrerHost: "google.com",
    landingPath: "/tools/window-cleaning-estimate-calculator",
    firstTouchAt: "2026-01-01T00:00:00.000Z",
  };

  it("appends bounded, URL-encoded attribution params without altering origin or path", () => {
    const result = appendAttributionParams(`${APP_URL}/signup`, record);
    const url = new URL(result);
    expect(url.origin).toBe(new URL(APP_URL).origin);
    expect(url.pathname).toBe("/signup");
    expect(url.searchParams.get("tva_utm_source")).toBe("newsletter");
    expect(url.searchParams.get("tva_referrer_host")).toBe("google.com");
  });

  it("cannot inject additional query parameters or alter the destination via a crafted value", () => {
    const malicious: FirstTouchRecord = {
      utmSource: "a&evil=1#fragment",
      landingPath: "/",
      firstTouchAt: "2026-01-01T00:00:00.000Z",
    };
    const result = appendAttributionParams(`${APP_URL}/signup`, malicious);
    const url = new URL(result);
    expect(url.searchParams.get("tva_utm_source")).toBe("a&evil=1#fragment");
    expect(url.searchParams.has("evil")).toBe(false);
    expect(url.hash).toBe("");
  });

  it("returns the href unchanged if it isn't a valid URL", () => {
    expect(appendAttributionParams("not a url", record)).toBe("not a url");
  });
});

describe("isAppOriginLink", () => {
  it("matches a link to the app origin", () => {
    expect(isAppOriginLink(`${APP_URL}/signup`)).toBe(true);
  });

  it("does not match a link to a different origin", () => {
    expect(isAppOriginLink("https://example.com/signup")).toBe(false);
  });

  it("does not match a relative, same-site link", () => {
    expect(isAppOriginLink("/guides")).toBe(false);
  });
});
