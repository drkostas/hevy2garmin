/**
 * The routine gateway over a fake client, and the DELETE it sends itself (#829).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GarminClient } from "garmin-auth";
import { deleteConnectApi, GarminHttpError } from "../../src/garmin";
import { routineGateway } from "../../src/routines/gateway";

const NO_WAIT = { delayMs: 0, sleep: async () => {} };

function fakeClient(over: Partial<Record<string, unknown>> = {}) {
  return {
    domain: "garmin.com",
    di_token: "token-1",
    refreshDiToken: vi.fn(async function (this: { di_token: string }) {
      this.di_token = "token-2";
    }),
    connectapi: vi.fn(async () => []),
    post: vi.fn(async () => ({})),
    ...over,
  };
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(...statuses: number[]) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    return new Response(status === 204 ? null : "{}", { status });
  }) as unknown as typeof fetch;
  return calls;
}

describe("a connectapi DELETE", () => {
  it("deletes with the client's token", async () => {
    const calls = answer(204);
    await expect(deleteConnectApi(fakeClient() as unknown as GarminClient, "/workout-service/workout/9")).resolves.toBe("deleted");
    expect(calls[0].url).toBe("https://connectapi.garmin.com/workout-service/workout/9");
    expect(calls[0].init.method).toBe("DELETE");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
  });

  it("reads a 404 as already gone", async () => {
    answer(404);
    await expect(deleteConnectApi(fakeClient() as unknown as GarminClient, "/workout-service/schedule/3")).resolves.toBe("gone");
  });

  it("refreshes the token once on a 401 and sends again", async () => {
    const calls = answer(401, 200);
    const client = fakeClient();
    await expect(deleteConnectApi(client as unknown as GarminClient, "/workout-service/workout/9")).resolves.toBe("deleted");
    expect(client.refreshDiToken).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect((calls[1].init.headers as Record<string, string>).Authorization).toBe("Bearer token-2");
  });

  it("throws with the status on any other failure", async () => {
    answer(500);
    const err = await deleteConnectApi(fakeClient() as unknown as GarminClient, "/workout-service/workout/9").catch((e) => e);
    expect(err).toBeInstanceOf(GarminHttpError);
    expect(err.status).toBe(500);
  });
});

describe("the routine gateway", () => {
  it("creates a workout and returns Garmin's id as text", async () => {
    const client = fakeClient({ post: vi.fn(async () => ({ workoutId: 1234 })) });
    const gw = routineGateway(client as unknown as GarminClient, NO_WAIT);
    await expect(gw.createWorkout({ workoutName: "Push" })).resolves.toBe("1234");
    expect(client.post).toHaveBeenCalledWith("/workout-service/workout", { workoutName: "Push" });
  });

  it("returns null rather than an invented id when Garmin's answer has none", async () => {
    const client = fakeClient({ post: vi.fn(async () => ({})) });
    const gw = routineGateway(client as unknown as GarminClient, NO_WAIT);
    await expect(gw.createWorkout({})).resolves.toBeNull();
    await expect(gw.schedule("1234", "2026-05-04")).resolves.toBeNull();
  });

  it("schedules on a date and returns the entry's id", async () => {
    const client = fakeClient({ post: vi.fn(async () => ({ workoutScheduleId: 88 })) });
    const gw = routineGateway(client as unknown as GarminClient, NO_WAIT);
    await expect(gw.schedule("1234", "2026-05-04")).resolves.toBe("88");
    expect(client.post).toHaveBeenCalledWith("/workout-service/schedule/1234", { date: "2026-05-04" });
  });

  it("calls a workout gone only on a 404", async () => {
    const missing = Object.assign(new Error("not found"), { status: 404 });
    const broken = Object.assign(new Error("server"), { status: 500 });
    const gone = routineGateway(fakeClient({ connectapi: vi.fn(async () => { throw missing; }) }) as unknown as GarminClient, NO_WAIT);
    const unsure = routineGateway(fakeClient({ connectapi: vi.fn(async () => { throw broken; }) }) as unknown as GarminClient, NO_WAIT);
    const there = routineGateway(fakeClient({ connectapi: vi.fn(async () => ({ workoutId: 1 })) }) as unknown as GarminClient, NO_WAIT);
    await expect(gone.workoutGone("1")).resolves.toBe(true);
    await expect(unsure.workoutGone("1")).resolves.toBe(false);
    await expect(there.workoutGone("1")).resolves.toBe(false);
  });

  it("deletes a workout and a calendar entry through the DELETE", async () => {
    const calls = answer(204, 404);
    const gw = routineGateway(fakeClient() as unknown as GarminClient, NO_WAIT);
    await expect(gw.deleteWorkout("9")).resolves.toBe("deleted");
    await expect(gw.unschedule("3")).resolves.toBe("gone");
    expect(calls.map((c) => c.url)).toEqual([
      "https://connectapi.garmin.com/workout-service/workout/9",
      "https://connectapi.garmin.com/workout-service/schedule/3",
    ]);
  });
});
