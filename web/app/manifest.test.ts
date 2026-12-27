import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import manifest from "./manifest";

/** The width and the height that a PNG names in its first bytes. */
const size = (path: string) => {
  const png = readFileSync(join(__dirname, "..", "public", path));
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

afterEach(() => vi.unstubAllEnvs());

describe("the website on the home screen of a phone", () => {
  it("has every picture in the size that it names", () => {
    const { icons = [] } = manifest();
    expect(icons.map((i) => size(i.src))).toEqual(icons.map((i) => i.sizes));
    // What Chrome asks for before it offers to install a website.
    expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(size("/icons/apple-180.png")).toBe("180x180");
  });

  it.each(["test-pw", ""])("is read by a phone without a sign-in (password %j)", async (password) => {
    vi.stubEnv("H2G_PASSWORD", password);
    vi.stubEnv("NODE_ENV", "production");
    const asked = ["/manifest.webmanifest", "/icons/apple-180.png", ...(manifest().icons ?? []).map((i) => i.src)];
    for (const path of asked) {
      const res = await proxy(new NextRequest(`http://h${path}`));
      expect([path, res.status, res.headers.get("x-middleware-next")]).toEqual([path, 200, "1"]);
    }
    // The start page is not open for that reason.
    expect((await proxy(new NextRequest("http://h/dashboard"))).status).toBeGreaterThanOrEqual(300);
  });
});
