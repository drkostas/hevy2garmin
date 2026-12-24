import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { config } from "../proxy";

const root = join(__dirname, "..", "..");
const runs = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

describe("the logo in the browser tab", () => {
  it("is served without the proxy, so the sign-in page shows it too", () => {
    expect(runs("/icon.svg")).toBe(false);
    expect(runs("/favicon.ico")).toBe(false);
    expect(runs("/dashboard")).toBe(true);
    expect(runs("/api/hevy/status")).toBe(true);
  });

  it("is the repository's own logo", () => {
    const icon = readFileSync(join(root, "web/app/icon.svg"), "utf8");
    expect(icon).toBe(readFileSync(join(root, "docs/logo.svg"), "utf8"));
  });
});
