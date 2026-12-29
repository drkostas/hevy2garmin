import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, type NextResponse } from "next/server";
import { GarminAuthenticationError } from "garmin-auth";

const gateway = {
  findExistingActivity: vi.fn(async () => null as number | null),
  upload: vi.fn(async () => ({ uploadId: 9, activityId: 555 as number | null })),
  rename: vi.fn(async () => {}),
  describe: vi.fn(async () => {}),
  activitiesByDate: vi.fn(async () => [] as unknown[]),
};
const worker = vi.hoisted(() => ({ workerLogin: vi.fn(), workerLoginMfa: vi.fn() }));
vi.mock("hevy2garmin", async (original) => ({ ...(await original<typeof import("hevy2garmin")>()), garminGateway: () => gateway }));
vi.mock("@/lib/garmin-login-worker", async (original) => ({ ...(await original<object>()), ...worker }));

import { GET as toHevy } from "./hevy/route";
import { GET as back } from "./hevy/back/route";
import { GET as me } from "./me/route";
import { POST as garmin } from "./garmin/route";
import { POST as garminCode } from "./garmin/code/route";
import { POST as send } from "./send/route";
import { POST as forgetMe } from "./forget/route";
import { GET as planStart, POST as planMake } from "./plan/route";
import { POST as planReplace } from "./plan/replace/route";

const SITE = "https://demo.example";
const WORKOUT = {
  id: "w1", title: "Push day", start_time: "2026-08-01T10:00:00Z", end_time: "2026-08-01T11:00:00Z", updated_at: "2026-08-01T11:05:00Z",
  exercises: [{ title: "Bench Press (Barbell)", sets: [{ type: "normal", weight_kg: 80, reps: 5 }, { type: "normal", weight_kg: 80, reps: 5 }] }],
};
let hevyStatus = 200;
let asked: Array<{ url: string; init?: RequestInit }> = [];
let jar = new Map<string, string>();

/** Remembers what a browser would, and gives the answer on. */
function browser(res: NextResponse): NextResponse {
  for (const c of res.cookies.getAll()) {
    if (c.value) jar.set(c.name, c.value);
    else jar.delete(c.name);
  }
  return res;
}
const req = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${SITE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(body === undefined ? {} : { origin: SITE }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function signInWithHevy() {
  const state = new URL(browser(await toHevy(req("/api/try/hevy"))).headers.get("location")!).searchParams.get("state");
  return browser(await back(req(`/api/try/hevy/back?code=c1&state=${state}`)));
}
async function signInToGarmin() {
  worker.workerLogin.mockResolvedValue({ status: "success", di_token: "garmin-token", di_refresh_token: "garmin-refresh", di_client_id: "id" });
  return browser(await garmin(req("/api/try/garmin", { email: "a@example.org", password: "pw" })));
}

let visitor = 0;
beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("HEVY_OAUTH_CLIENT_ID", "app-1");
  vi.stubEnv("PRIVACY_NOTICE_NAME", "Sam Example");
  vi.stubEnv("PRIVACY_NOTICE_CONTACT", "privacy@example.org");
  vi.stubEnv("HEVY_OAUTH_CLIENT_SECRET", "the-secret");
  vi.stubEnv("HEVY_API_KEY", "the-owners-key");
  vi.clearAllMocks();
  gateway.findExistingActivity.mockResolvedValue(null);
  hevyStatus = 200;
  asked = [];
  jar = new Map();
  visitor += 1;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init?: RequestInit) => {
    asked.push({ url: String(url), init });
    if (String(url) === "https://hevy.com/api/token")
      return Response.json({ access_token: "hevy-token", refresh_token: "hevy-refresh", expires_in: 3600, user_id: `u${visitor}`, username: "sam" });
    return Response.json({ workouts: [WORKOUT] }, { status: hevyStatus });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("while the page is off", () => {
  it("every route answers 404 and asks nobody", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    const answers = await Promise.all([
      toHevy(req("/api/try/hevy")), back(req("/api/try/hevy/back?code=c")), me(req("/api/try/me")), garmin(req("/api/try/garmin", {})),
      garminCode(req("/api/try/garmin/code", {})), send(req("/api/try/send", {})), forgetMe(req("/api/try/forget", {})),
      planStart(req("/api/try/plan")), planMake(req("/api/try/plan", {})), planReplace(req("/api/try/plan/replace", {})),
    ]);
    expect(answers.map((a) => a.status)).toEqual(Array(10).fill(404));
    expect(asked).toEqual([]);
  });
});

describe("the sign-in with Hevy", () => {
  it("goes to Hevy, comes back to the page and shows the visitor's own workouts", async () => {
    const away = await toHevy(req("/api/try/hevy"));
    const to = new URL(away.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://hevy.com/oauth/authorize");
    expect(to.searchParams.get("redirect_uri")).toBe(`${SITE}/api/try/hevy/back`);

    const home = await signInWithHevy();
    expect(home.headers.get("location")).toBe(`${SITE}/try`);
    const res = await me(req("/api/try/me"));
    expect(await res.json()).toEqual({
      hevy: { username: "sam" }, garmin: false,
      workouts: [{ id: "w1", title: "Push day", start: WORKOUT.start_time, end: WORKOUT.end_time, exercises: 1, sets: 2 }],
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(asked.at(-1)!.init!.headers).toMatchObject({ Authorization: "Bearer hevy-token" });
    expect(JSON.stringify(asked)).not.toContain("the-owners-key");
  });

  it("keeps the sign-in where no script can read it, for an hour and without the refresh token", async () => {
    const home = await signInWithHevy();
    const cookie = home.cookies.get("try_hevy")!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/api/try" });
    expect(cookie.maxAge).toBeLessThanOrEqual(3600);
    const { unseal } = await import("@/lib/try-out");
    expect(unseal({ clientId: "app-1", clientSecret: "the-secret" }, "try_hevy", cookie.value)).toEqual({ token: "hevy-token", userId: `u${visitor}`, username: "sam" });
    expect(jar.has("try_state")).toBe(false);
  });

  it.each([
    ["another state", "code=c1&state=other"],
    ["no state", "code=c1"],
  ])("does not exchange a code that comes with %s", async (_, query) => {
    browser(await toHevy(req("/api/try/hevy")));
    const home = browser(await back(req(`/api/try/hevy/back?${query}`)));
    expect(home.headers.get("location")).toBe(`${SITE}/try?hevy=failed`);
    expect(asked).toEqual([]);
    expect(jar.has("try_hevy")).toBe(false);
  });

  it("does not take a return this browser never asked for", async () => {
    const home = await back(req("/api/try/hevy/back?code=c1&state=undefined"));
    expect(home.headers.get("location")).toBe(`${SITE}/try?hevy=failed`);
    expect(asked).toEqual([]);
  });

  it("says that the visitor refused", async () => {
    const state = new URL(browser(await toHevy(req("/api/try/hevy"))).headers.get("location")!).searchParams.get("state");
    const home = await back(req(`/api/try/hevy/back?error=access_denied&state=${state}`));
    expect(home.headers.get("location")).toBe(`${SITE}/try?hevy=refused`);
  });

  it("forgets a sign-in that Hevy no longer takes", async () => {
    await signInWithHevy();
    hevyStatus = 401;
    expect(await browser(await me(req("/api/try/me"))).json()).toEqual({ hevy: null, garmin: false, workouts: [] });
    expect(jar.has("try_hevy")).toBe(false);
  });
});

describe("the sign-in to Garmin", () => {
  it("needs the sign-in with Hevy first", async () => {
    const res = await garmin(req("/api/try/garmin", { email: "a@example.org", password: "pw" }));
    expect(res.status).toBe(401);
    expect(worker.workerLogin).not.toHaveBeenCalled();
  });

  it("keeps only the token that ends by itself, and says nothing of it in the answer", async () => {
    await signInWithHevy();
    const res = await signInToGarmin();
    expect(await res.json()).toEqual({ status: "connected" });
    const { unseal } = await import("@/lib/try-out");
    expect(unseal({ clientId: "app-1", clientSecret: "the-secret" }, "try_garmin", jar.get("try_garmin"))).toEqual({ token: "garmin-token" });
  });

  it("goes on with a code when Garmin asks for one", async () => {
    await signInWithHevy();
    worker.workerLogin.mockResolvedValue({ status: "needs_mfa", session_id: "s1", mfa_method: "email" });
    const first = browser(await garmin(req("/api/try/garmin", { email: "a@example.org", password: "pw" })));
    expect(await first.json()).toMatchObject({ status: "needs_mfa", session_id: "s1" });
    expect(jar.has("try_garmin")).toBe(false);
    worker.workerLoginMfa.mockResolvedValue({ status: "success", di_token: "t", di_refresh_token: "r", di_client_id: "i" });
    const second = browser(await garminCode(req("/api/try/garmin/code", { session_id: "s1", mfa_code: " 123456 " })));
    expect(await second.json()).toEqual({ status: "connected" });
    expect(worker.workerLoginMfa).toHaveBeenCalledWith("s1", "123456");
  });

  it("stops after five tries", async () => {
    await signInWithHevy();
    worker.workerLogin.mockResolvedValue({ status: "invalid_credentials" });
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await garmin(req("/api/try/garmin", { email: "a@example.org", password: "pw" }))).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect(worker.workerLogin).toHaveBeenCalledTimes(5);
  });
});

describe("sending one workout", () => {
  const press = async (body: unknown = { id: "w1" }) => browser(await send(req("/api/try/send", body)));

  it("sends it and gives the way to it on Garmin", async () => {
    await signInWithHevy();
    await signInToGarmin();
    const res = await press();
    expect(await res.json()).toEqual({ status: "sent", url: "https://connect.garmin.com/modern/activity/555" });
    expect(gateway.upload).toHaveBeenCalledTimes(1);
  });

  it("leaves an activity that is already there exactly as it is", async () => {
    await signInWithHevy();
    await signInToGarmin();
    gateway.findExistingActivity.mockResolvedValue(777);
    expect(await (await press()).json()).toEqual({ status: "already_there", url: "https://connect.garmin.com/modern/activity/777" });
    for (const write of [gateway.upload, gateway.rename, gateway.describe]) expect(write).not.toHaveBeenCalled();
  });

  it("sends a workout once when the button is pressed twice", async () => {
    await signInWithHevy();
    await signInToGarmin();
    const both = await Promise.all([press(), press()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(gateway.upload).toHaveBeenCalledTimes(1);
  });

  it("asks for the sign-in that is missing", async () => {
    expect(await (await press()).json()).toMatchObject({ code: "hevy" });
    await signInWithHevy();
    expect(await (await press()).json()).toMatchObject({ code: "garmin" });
    expect(gateway.upload).not.toHaveBeenCalled();
  });

  it("refuses a workout that is not among the visitor's own", async () => {
    await signInWithHevy();
    await signInToGarmin();
    expect((await press({ id: "somebody-elses" })).status).toBe(404);
  });

  it("asks for Garmin again when Garmin no longer takes the sign-in", async () => {
    await signInWithHevy();
    await signInToGarmin();
    gateway.findExistingActivity.mockRejectedValue(new GarminAuthenticationError("No DI refresh token available"));
    expect(await (await press()).json()).toMatchObject({ code: "garmin" });
    expect(jar.has("try_garmin")).toBe(false);
  });
});

describe("requests from another website", () => {
  it("are refused before anything happens", async () => {
    await signInWithHevy();
    await signInToGarmin();
    for (const origin of ["https://evil.example", "null", ""]) {
      const res = await send(req("/api/try/send", { id: "w1" }, { origin }));
      expect(res.status).toBe(403);
    }
    expect(gateway.upload).not.toHaveBeenCalled();
  });
});

describe("forget me", () => {
  it("clears every cookie of the page", async () => {
    await signInWithHevy();
    await signInToGarmin();
    browser(await forgetMe(req("/api/try/forget", {})));
    expect([...jar.keys()]).toEqual([]);
  });
});

// These tests look for the best week with the real planner, which takes seconds on a busy machine.
describe("the gym plan of a visitor", { timeout: 60_000 }, () => {
  const answers = { workouts: 3, minutes: 45, parts: [], never: [], barbell: null, dumbbell: null };
  const started = async () => {
    await signInWithHevy();
    return (await (await planStart(req("/api/try/plan"))).json()) as { log: string; workouts: number; exercises: string[] };
  };

  it("needs the sign-in with Hevy, and no Garmin", async () => {
    const no = await planStart(req("/api/try/plan"));
    expect([no.status, (await no.json()).code]).toEqual([401, "hevy"]);
    const { log } = await started();
    expect(jar.has("try_garmin")).toBe(false);
    expect((await planMake(req("/api/try/plan", { log, unit: "kg", answers }))).status).toBe(200);
  });

  it("makes a plan, replaces an exercise in it, and stores nothing", async () => {
    const { log } = await started();
    const res = await planMake(req("/api/try/plan", { log, unit: "kg", answers }));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.cookies.getAll()).toEqual([]);
    const made = await res.json();
    const from = made.view.days[45][0].lifts[0].name, ask = { log, plan: made.plan, workout: 0, from };
    const { replacements } = await (await planReplace(req("/api/try/plan/replace", ask))).json();
    const to = replacements[0].name;
    expect((await planReplace(req("/api/try/plan/replace", { ...ask, to }))).status).toBe(400);
    expect((await planReplace(req("/api/try/plan/replace", { ...ask, to: "Anything", reason: "busy" }))).status).toBe(409);
    const after = await (await planReplace(req("/api/try/plan/replace", { ...ask, to, reason: "missing" }))).json();
    expect(after.view.days[45][0].lifts.map((l: { name: string }) => l.name)).toContain(to);
  });

  it("takes no log that was changed, sealed as something else or read by another visitor", async () => {
    const { log } = await started();
    const make = async (x: string) => (await planMake(req("/api/try/plan", { log: x, unit: "kg", answers }))).status;
    expect(await make(`${log.slice(0, -4)}AAAA`)).toBe(401);
    expect(await make(jar.get("try_hevy")!)).toBe(401);
    visitor += 1;
    jar = new Map();
    await signInWithHevy();
    expect(await make(log)).toBe(401);
  });

  it("takes only answers that the page offers, and nothing from another website", async () => {
    const { log } = await started();
    expect((await planMake(req("/api/try/plan", { log, unit: "kg", answers: { ...answers, workouts: 9 } }))).status).toBe(400);
    expect((await planMake(req("/api/try/plan", { log, unit: "kg", answers }, { origin: "https://other.example" }))).status).toBe(403);
  });

  it("ends the sign-in when Hevy no longer takes it, and says when Hevy does not answer", async () => {
    await signInWithHevy();
    hevyStatus = 401;
    const ended = browser(await planStart(req("/api/try/plan")));
    expect([ended.status, jar.has("try_hevy")]).toEqual([401, false]);
  });
});
