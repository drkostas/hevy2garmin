import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));

import { MappingForm } from "./mapping-form";
import { MappingsTable } from "./mappings-table";

// What a press and a key do is tried in a real browser (e2e/db/exercise-names.spec.ts).
describe("the form for a name on Garmin", () => {
  const html = renderToStaticMarkup(<MappingForm categories={[{ id: 0, name: "Bench Press" }, { id: 11, name: "Hip Stability" }]} />);

  it("has one search field, which a screen reader knows as a combobox with a list", () => {
    expect(html).toMatch(/<input[^>]*role="combobox"[^>]*aria-label="Exercise on Garmin"[^>]*aria-expanded="false"/);
    const list = html.match(/aria-controls="([^"]+)"/)![1];
    expect(html).toContain(`id="${list}" role="listbox"`);
  });

  it("keeps the group and the number within reach", () => {
    expect(html).toContain("Or give the group and the number yourself");
    expect(html).toContain("Group on Garmin");
    expect(html).toMatch(/<input type="number" min="0"/);
  });
});

describe("the table of names", () => {
  it("shows what the page worked out for each pair", () => {
    const html = renderToStaticMarkup(<MappingsTable builtin={[{ name: "Dead Bug", category: 11, subcategory: 1, garmin: "Dead Bug, Hip Stability" }]} custom={[{ name: "My Lift", category: 11, subcategory: 900, garmin: "Hip Stability, number 900" }]} />);
    expect(html).toContain("Dead Bug, Hip Stability");
    expect(html).toContain("Hip Stability, number 900");
  });
});
