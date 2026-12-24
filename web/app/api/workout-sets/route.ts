import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getHevyClient, withKeyStatus } from "@/lib/hevy-sync";
import {
  forgetWorkoutSets,
  keepWorkoutSetsAgain,
  loadKeptSets,
  readWorkoutsStep,
  type WorkoutReader,
} from "@/lib/workout-sets";

// Reads Hevy and the app's own table at request time — never at build.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const failed = (err: unknown, status: number) =>
  NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });

/**
 * The kept exercises and sets of each workout (#918).
 *
 * POST { action: "read" }  one step of reading what Hevy has: the next pages of the history, or
 *                          what changed since the last time. The caller repeats it until `complete`.
 * POST { action: "keep" }  turn it on again after a delete.
 * DELETE                   delete every kept set and stop keeping them.
 *
 * Every answer is { ok, enabled, complete, count }. No call to Garmin and no change on Hevy.
 * The proxy refuses all of them in the demo and without a session.
 */
export async function POST(request: Request) {
  let action: unknown;
  try {
    action = ((await request.json()) as { action?: unknown } | null)?.action;
  } catch {
    action = undefined;
  }
  if (action !== "read" && action !== "keep") {
    return NextResponse.json({ ok: false, error: 'Send { "action": "read" } or { "action": "keep" }.' }, { status: 400 });
  }

  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch (err) {
    return failed(err, 503);
  }
  try {
    if (action === "keep") {
      await keepWorkoutSetsAgain(sql);
    } else {
      const hevy = (await getHevyClient()) as unknown as WorkoutReader;
      await withKeyStatus(() => readWorkoutsStep(sql, hevy));
    }
    return NextResponse.json({ ok: true, ...(await loadKeptSets(sql)) });
  } catch (err) {
    return failed(err, 502);
  }
}

export async function DELETE() {
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch (err) {
    return failed(err, 503);
  }
  try {
    const deleted = await forgetWorkoutSets(sql);
    return NextResponse.json({ ok: true, deleted, ...(await loadKeptSets(sql)) });
  } catch (err) {
    return failed(err, 500);
  }
}
