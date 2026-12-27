import { expect, it } from "vitest";
import { HevyAuthError, HevyClient, HevyHttpError } from "../src/hevy";

const client = (statuses: number[], calls: [string, string][]) => new HevyClient("key", undefined, { callDelayMs: 0, retryBackoffMs: 0, fetchImpl: (async (url: string, init: RequestInit) => {
  calls.push([init.method ?? "GET", url.replace("https://api.hevyapp.com/v1", "")]);
  return new Response("{}", { status: statuses[Math.min(calls.length, statuses.length) - 1]! });
}) as unknown as typeof fetch });

it("creates with POST, and does not repeat it after a 503, because Hevy may have created the routine", async () => {
  const calls: [string, string][] = [];
  await expect(client([503, 201], calls).createRoutine({})).rejects.toMatchObject({ name: "HevyHttpError", status: 503 });
  expect(calls).toEqual([["POST", "/routines"]]);
  const again: [string, string][] = [];
  await client([429, 201], again).createRoutine({});
  expect(again).toHaveLength(2);
});

it("replaces with PUT, repeats it after a 503, and says when the routine is gone", async () => {
  const calls: [string, string][] = [];
  await client([503, 200], calls).updateRoutine("a/b", {});
  expect(calls).toEqual([["PUT", "/routines/a%2Fb"], ["PUT", "/routines/a%2Fb"]]);
  await expect(client([404], []).updateRoutine("r", {})).rejects.toBeInstanceOf(HevyHttpError);
  await expect(client([401], []).updateRoutine("r", {})).rejects.toBeInstanceOf(HevyAuthError);
});
