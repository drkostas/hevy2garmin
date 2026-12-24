import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  did: [] as string[],
  fail: null as string | null,
}));
vi.mock("@/lib/db", () => ({ getDb: () => "sql" }));
vi.mock("@/lib/hevy-sync", () => ({
  getHevyClient: async () => "hevy",
  withKeyStatus: (run: () => Promise<unknown>) => run(),
}));
vi.mock("@/lib/workout-sets", () => ({
  readWorkoutsStep: async (sql: string, hevy: string) => {
    if (h.fail) throw new Error(h.fail);
    h.did.push(`read ${sql} ${hevy}`);
  },
  keepWorkoutSetsAgain: async () => void h.did.push("keep"),
  forgetWorkoutSets: async () => {
    h.did.push("forget");
    return 12;
  },
  loadKeptSets: async () => ({ enabled: true, complete: false, count: 50 }),
}));

import { DELETE, POST } from "./route";

const post = (body?: string) => POST(new Request("http://h/api/workout-sets", { method: "POST", body }));

beforeEach(() => {
  h.did.length = 0;
  h.fail = null;
});

describe("/api/workout-sets (#918)", () => {
  it("reads one step and says where it stands", async () => {
    const res = await post('{"action":"read"}');
    expect(await res.json()).toEqual({ ok: true, enabled: true, complete: false, count: 50 });
    expect(h.did).toEqual(["read sql hevy"]);
  });

  it("turns it on again", async () => {
    expect((await post('{"action":"keep"}')).status).toBe(200);
    expect(h.did).toEqual(["keep"]);
  });

  it.each([undefined, "", "null", "{", '{"action":"delete"}'])("does nothing for the body %s", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(h.did).toEqual([]);
  });

  it("passes on why Hevy could not be read", async () => {
    h.fail = "Hevy API key invalid";
    const res = await post('{"action":"read"}');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: "Hevy API key invalid" });
  });

  it("deletes and says how many", async () => {
    expect(await (await DELETE()).json()).toMatchObject({ ok: true, deleted: 12 });
    expect(h.did).toEqual(["forget"]);
  });
});
