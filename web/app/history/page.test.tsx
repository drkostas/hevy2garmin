import { describe, expect, it, vi } from "vitest";

const went = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect: went, permanentRedirect: went }));

import HistoryPage from "./page";

/** All workouts stand on one page now. A bookmark of the old history page still has to arrive there. */
describe("the old address of the history", () => {
  it("leads to the page with all workouts", () => {
    HistoryPage();
    expect(went).toHaveBeenCalledWith("/workouts");
  });
});
