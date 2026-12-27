import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const file = vi.hoisted(() => ({ address: null as string | null }));
vi.mock("./kept-address", () => ({ readAddress: () => file.address, keepAddress: (base: string) => void (file.address = base) }));
// Outside a component the hook is only the reading of the present state.
vi.mock("react", () => ({ useSyncExternalStore: (_: unknown, read: () => unknown) => read() }));

type Answer = [status: number, body: unknown];
/** What the server says for each path. A path that is not here is a page of another website. */
let answers: Record<string, Answer>;
const asked = vi.fn();
const load = async () => {
  vi.resetModules();
  return import("./server");
};

beforeEach(() => {
  file.address = null;
  answers = { "/api/login": [200, { ok: true, next: "/dashboard" }], "/api/phone/start": [200, { title: "Your workouts" }], "/api/logout": [200, { ok: true }] };
  asked.mockClear();
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    asked(url, init?.body);
    const { host, pathname } = new URL(url);
    if (host === "nobody.example.org") throw new TypeError("Network request failed");
    const [status, body] = answers[pathname] ?? [404, "<html>"];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the sign-in", () => {
  it("asks for an address first, and remembers it without the password", async () => {
    const s = await load();
    expect(s.useServer()).toEqual({ base: null, open: false });
    expect(await s.signIn("h2g.example.org/dashboard", "secret")).toBeNull();
    expect(s.useServer()).toEqual({ base: "https://h2g.example.org", open: true });
    expect(file.address).toBe("https://h2g.example.org");
    expect(asked.mock.calls).toEqual([["https://h2g.example.org/api/login", '{"password":"secret"}'], ["https://h2g.example.org/api/phone/start", undefined]]);
    // The first screen has its answer already.
    expect(s.kept.get("start")?.data).toEqual({ title: "Your workouts" });
  });

  it.each<[string, Record<string, Answer>, RegExp]>([
    ["a wrong password", { "/api/login": [401, { error: "Incorrect password" }] }, /not the password/],
    ["too many tries", { "/api/login": [429, { error: "Too many attempts. Try again in 5 minutes." }] }, /^Too many attempts\. Try again in 5 minutes\.$/],
    ["another website", { "/api/login": [404, "<html>"] }, /There is no hevy2garmin at https:\/\/h2g\.example\.org\./],
    ["a website that answers with something else", { "/api/login": [200, { hello: 1 }] }, /There is no hevy2garmin/],
    ["a server that does not know the app", { "/api/phone/start": [404, "<html>"] }, /older than this app/],
    ["a server without a password", { "/api/phone/start": [401, { ok: false, error: "Auth is not configured: set H2G_PASSWORD" }] }, /^Auth is not configured: set H2G_PASSWORD\.$/],
    ["a cookie that did not stay", { "/api/phone/start": [401, "Unauthorized"] }, /did not keep the sign-in/],
  ])("says what is wrong with %s", async (_, other, words) => {
    Object.assign(answers, other);
    const s = await load();
    expect(await s.signIn("h2g.example.org", "secret")).toMatch(words);
    expect(s.useServer().open).toBe(false);
    expect(file.address).toBeNull();
  });

  it("says that nothing answers, and lets a database that is down pass", async () => {
    const s = await load();
    expect(await s.signIn("nobody.example.org", "secret")).toMatch(/^Nothing answers at https:\/\/nobody\.example\.org\./);
    answers["/api/phone/start"] = [503, { error: "The database is not answering." }];
    expect(await s.signIn("h2g.example.org", "secret")).toBeNull();
    expect(s.useServer().open).toBe(true);
    expect(s.kept.size).toBe(0);
  });

  it("asks again once the sign-in does not count any more, and keeps the address", async () => {
    file.address = "https://h2g.example.org";
    const s = await load();
    expect(s.useServer().open).toBe(true);
    answers["/api/phone/start"] = [401, "Unauthorized"];
    await s.ask("/api/phone/start");
    expect(s.useServer()).toEqual({ base: "https://h2g.example.org", open: false });
  });

  it("ends only when the server says so", async () => {
    file.address = "https://h2g.example.org";
    const s = await load();
    answers["/api/logout"] = [500, { error: "Broken" }];
    expect(await s.signOut()).toBe("Broken.");
    expect(s.useServer().open).toBe(true);
    answers["/api/logout"] = [200, { ok: true }];
    expect(await s.signOut()).toBeNull();
    expect(s.useServer()).toEqual({ base: "https://h2g.example.org", open: false });
    file.address = "https://nobody.example.org";
    expect(await (await load()).signOut()).toMatch(/You are still signed in\.$/);
  });
});
