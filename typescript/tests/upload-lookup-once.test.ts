import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadFit } from "../src/garmin";
import { garminGateway } from "../src/sync/gateway";
import type { GarminClient } from "garmin-auth";

/**
 * The lookup after an accepted upload must never send the upload again (#834).
 *
 * Garmin can accept an import with a 202 and no activity id, and the id is then
 * found by start time. If that lookup failed, the error left `uploadFit`, so a
 * rate limiter wrapped around the whole call read a 429 there as "try again" and
 * posted the same FIT a second time.
 */

const START = "2026-03-15T18:02:00+00:00";

function setup(lookup: () => Promise<unknown>) {
  const connectapi = vi.fn(lookup);
  const client = { domain: "garmin.com", di_token: "t", connectapi } as unknown as GarminClient;
  const post = vi.fn(async () => ({
    status: 202,
    json: async () => ({ detailedImportResult: { uploadId: 7, successes: [], failures: [] } }),
    text: async () => "",
  }));
  vi.stubGlobal("fetch", post);
  return { client, post, connectapi };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle<T>(p: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return p;
}

describe("an accepted upload whose lookup fails", () => {
  it("posts once through the gateway when the lookup is rate limited, and returns no activity id", async () => {
    const { client, post, connectapi } = setup(async () => {
      throw new Error("connectapi /activitylist-service/activities/search/activities → 429");
    });
    const gateway = garminGateway(client, { delayMs: 0, baseWaitMs: 1 });
    const result = await settle(gateway.upload(new Uint8Array([1]), START, null));
    expect(result).toEqual({ uploadId: 7, activityId: null });
    expect(post).toHaveBeenCalledTimes(1);
    expect(connectapi).toHaveBeenCalledTimes(1);
  });

  it("returns no activity id when the lookup fails for another reason", async () => {
    const { client, post } = setup(async () => {
      throw new Error("connectapi /activitylist-service/activities/search/activities → 500");
    });
    const result = await settle(uploadFit(client, new Uint8Array([1]), START));
    expect(result).toEqual({ uploadId: 7, activityId: null });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("still resolves the id when the lookup answers", async () => {
    const { client, post } = setup(async () => [
      { activityId: 991, activityType: { typeKey: "strength_training" }, startTimeGMT: "2026-03-15 18:02:30" },
    ]);
    const result = await settle(uploadFit(client, new Uint8Array([1]), START));
    expect(result).toEqual({ uploadId: 7, activityId: 991 });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("still retries the post itself when Garmin rate limits the upload", async () => {
    const { client, post } = setup(async () => [
      { activityId: 992, activityType: { typeKey: "strength_training" }, startTimeGMT: "2026-03-15 18:02:30" },
    ]);
    post.mockImplementationOnce(async () => ({ status: 429, json: async () => ({}), text: async () => "Too Many Requests" }));
    const gateway = garminGateway(client, { delayMs: 0, baseWaitMs: 1 });
    const result = await settle(gateway.upload(new Uint8Array([1]), START, null));
    expect(result).toEqual({ uploadId: 7, activityId: 992 });
    expect(post).toHaveBeenCalledTimes(2);
  });
});
