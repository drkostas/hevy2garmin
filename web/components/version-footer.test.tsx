import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VersionFooterView } from "./version-footer";

const render = (version: Parameters<typeof VersionFooterView>[0]["version"]) =>
  renderToStaticMarkup(<VersionFooterView version={version} />);

describe("VersionFooterView", () => {
  it("shows the deployed short commit and ref", () => {
    const html = render({
      commit: "abcdef1234567890",
      short: "abcdef1",
      ref: "main",
    });

    expect(html).toContain("Version: abcdef1, main");
  });

  it("shows unknown when version information is unavailable", () => {
    const html = render({
      commit: null,
      short: null,
      ref: null,
    });

    expect(html).toContain("Version: unknown");
    expect(html).not.toMatch(/Version: [^<]*,/);
  });

  it("derives a short commit when only the full commit is available", () => {
    const html = render({
      commit: "1234567890abcdef",
      ref: "feature/test",
    });

    expect(html).toContain("Version: 1234567, feature/test");
  });

  it("shows only the commit when the ref is unavailable", () => {
    const html = render({
      commit: "abcdef1234567890",
      short: "abcdef1",
      ref: null,
    });

    expect(html).toContain("Version: abcdef1");
    expect(html).not.toContain("unknown");
    expect(html).not.toMatch(/Version: [^<]*,/);
  });

  it("shows only the ref when the commit is unavailable", () => {
    const html = render({
      commit: null,
      short: null,
      ref: "main",
    });

    expect(html).toContain("Version: main");
    expect(html).not.toContain("unknown");
    expect(html).not.toMatch(/Version: [^<]*,/);
  });

  it("links to soma, the project this one is part of", () => {
    const html = render(null);

    expect(html).toMatch(/<a href="https:\/\/github\.com\/drkostas\/soma"[^>]*>part of soma<\/a>/);
    expect(html).toContain("a self-hosted dashboard for Garmin, Hevy and Strava data");
  });
});
