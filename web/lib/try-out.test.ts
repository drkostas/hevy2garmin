import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noticeBy, seal, tooMany, tryApp, tryOffered, unseal } from "./try-out";

const APP = { clientId: "app-1", clientSecret: "the-secret" };
const HOUR = 3_600_000;

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("HEVY_OAUTH_CLIENT_ID", APP.clientId);
  vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", APP.clientSecret);
  vi.stubEnv("PRIVACY_NOTICE_NAME", "Sam Example");
  vi.stubEnv("PRIVACY_NOTICE_CONTACT", "privacy@example.org");
});
afterEach(() => vi.unstubAllEnvs());

describe("tryApp", () => {
  it("is on only in demo mode with both credentials", () => {
    expect(tryApp()).toEqual(APP);
    vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", " ");
    expect(tryApp()).toBeNull();
    vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", APP.clientSecret);
    vi.stubEnv("DEMO_MODE", "false");
    expect(tryApp()).toBeNull();
  });
});

it("is offered to everybody only after Hevy has approved the app, and never where the page is off", () => {
  for (const said of ["", "false", "yes"]) {
    vi.stubEnv("HEVY_OAUTH_APPROVED", said);
    expect(tryOffered(), said).toBe(false);
  }
  vi.stubEnv("HEVY_OAUTH_APPROVED", "true");
  expect(tryOffered()).toBe(true);
  vi.stubEnv("HEVY_OAUTH_CLIENT_ID", "");
  expect(tryOffered()).toBe(false);
});

it("the page stays off until the privacy notice can say who answers for it and where", () => {
  expect(noticeBy()).toEqual({ name: "Sam Example", contact: "privacy@example.org" });
  vi.stubEnv("PRIVACY_NOTICE_CONTACT", "https://example.org/contact");
  expect(tryApp()).toEqual(APP);
  for (const contact of ["", "ask me", "http://example.org", "javascript:alert(1)"]) {
    vi.stubEnv("PRIVACY_NOTICE_CONTACT", contact);
    expect(tryApp(), contact).toBeNull();
  }
  vi.stubEnv("PRIVACY_NOTICE_CONTACT", "privacy@example.org");
  vi.stubEnv("PRIVACY_NOTICE_NAME", " ");
  expect(tryApp()).toBeNull();
});

describe("the seal", () => {
  const until = Date.now() + HOUR;
  const sealed = seal(APP, "try_garmin", { token: "tok-123" }, until);

  it("gives the value back and hides it from the browser", () => {
    expect(unseal(APP, "try_garmin", sealed)).toEqual({ token: "tok-123" });
    expect(Buffer.from(sealed, "base64url").toString("latin1")).not.toContain("tok-123");
  });
  it("refuses a changed cookie, every byte of it", () => {
    const raw = Buffer.from(sealed, "base64url");
    for (let i = 0; i < raw.length; i++) {
      const other = Buffer.from(raw);
      other[i] ^= 1;
      expect(unseal(APP, "try_garmin", other.toString("base64url"))).toBeNull();
    }
  });
  it("refuses a cookie sealed for another place, by another app, or over", () => {
    expect(unseal(APP, "try_hevy", sealed)).toBeNull();
    expect(unseal({ ...APP, clientSecret: "another" }, "try_garmin", sealed)).toBeNull();
    expect(unseal(APP, "try_garmin", sealed, until)).toBeNull();
    expect(unseal(APP, "try_garmin", undefined)).toBeNull();
    expect(unseal(APP, "try_garmin", "short")).toBeNull();
  });
  it("keeps a Garmin token of the usual size under the limit of a browser", () => {
    expect(seal(APP, "try_garmin", { token: "x".repeat(2100) }, until).length).toBeLessThan(3900);
  });
});

describe("tooMany", () => {
  it("lets five tries through, counts each visitor apart and forgets after the window", () => {
    const at = (now: number, who = "a") => tooMany(who, 5, 1000, now);
    expect([0, 1, 2, 3, 4].map((t) => at(t))).toEqual([false, false, false, false, false]);
    expect(at(5)).toBe(true);
    expect(at(5, "b")).toBe(false);
    expect(at(1000)).toBe(false);
    expect(at(1000.5)).toBe(true);
  });
});
