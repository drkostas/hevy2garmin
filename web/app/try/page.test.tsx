import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));

import PrivacyPage from "../privacy/page";
import TryPage, { generateMetadata } from "./page";

const page = async () => renderToStaticMarkup(await TryPage());
const notice = async () => renderToStaticMarkup(await PrivacyPage());

describe("the page where a visitor tries hevy2garmin", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("HEVY_OAUTH_CLIENT_ID", "app-1");
    vi.stubEnv("PRIVACY_NOTICE_NAME", "Sam Example");
    vi.stubEnv("PRIVACY_NOTICE_CONTACT", "privacy@example.org");
    vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", "the-secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("starts with Hevy, and offers Garmin only after it", async () => {
    const html = await page();
    expect(html).toContain('href="/api/try/hevy"');
    expect(html).toContain("reads your last five workouts from Hevy");
    expect(html).toContain("Comes after Hevy");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("the-secret");
  });
  it("is not there without the credentials, nor on a copy that belongs to one person", async () => {
    vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", "");
    await expect(page()).rejects.toThrow("404");
    vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", "the-secret");
    vi.stubEnv("DEMO_MODE", "false");
    await expect(page()).rejects.toThrow("404");
  });
  it("asks search engines to leave it out until Hevy has approved the app", () => {
    vi.stubEnv("HEVY_OAUTH_APPROVED", "");
    expect(generateMetadata().robots).toEqual({ index: false, follow: false });
    vi.stubEnv("HEVY_OAUTH_APPROVED", "true");
    expect(generateMetadata().robots).toBeUndefined();
  });
  it("names who answers for the notice, and the notice is there exactly when the page is", async () => {
    expect(await page()).toContain('href="/privacy"');
    const html = await notice();
    expect(html).toContain("Sam Example makes hevy2garmin and answers for this page.");
    expect(html).toContain('href="mailto:privacy@example.org"');
    vi.stubEnv("PRIVACY_NOTICE_CONTACT", "");
    await expect(page()).rejects.toThrow("404");
    await expect(notice()).rejects.toThrow("404");
  });
});
