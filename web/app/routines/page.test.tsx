import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// No connection string, exactly as lib/db reports it. A read path that opens the
// database in demo mode would throw here.
vi.mock("@/lib/db", () => ({
  getDb: () => {
    throw new Error("No Postgres connection string.");
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// connection() throws outside a request scope, so stand in for it and count the calls.
const waitedForRequest = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: waitedForRequest,
}));

import RoutinesPage from "./page";

const previousDemo = process.env.DEMO_MODE;
beforeEach(() => {
  waitedForRequest.mockClear();
});
afterEach(() => {
  process.env.DEMO_MODE = previousDemo;
});

describe("Routines page render mode", () => {
  it("outside demo mode it waits for a request and reads the database", async () => {
    process.env.DEMO_MODE = "";
    const html = renderToStaticMarkup(await RoutinesPage());
    expect(waitedForRequest).toHaveBeenCalledTimes(1);
    expect(html).toContain("No database is configured");
  });

  it("in demo mode it needs no request and lists the sample routines", async () => {
    process.env.DEMO_MODE = "true";
    const html = renderToStaticMarkup(await RoutinesPage());
    expect(waitedForRequest).not.toHaveBeenCalled();
    expect(html).toContain("Deadlift Focus");
    expect(html).toContain("Push Day A");
    expect(html).not.toContain("No database is configured");
  });
});
