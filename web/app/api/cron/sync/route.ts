import { after, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { pushAfterWorkout } from "@/lib/gym-plan";
import { demoMode } from "@/lib/demo";
import { bearerMatches } from "@/lib/bearer";
import { syncWaiting } from "@/lib/sync-waiting";

// Runs the sync at request time — never at build.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/sync, for the scheduler of a server of your own. It requires
 * `Authorization: Bearer <CRON_SECRET>` and works through everything that waits, up to a cap.
 * On Vercel the timer calls /api/scheduled-sync instead.
 */
export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  // The public demo has no database and only placeholder credentials, so there is nothing to sync.
  if (demoMode()) return NextResponse.json({ ok: true, mode: "demo", reason: "sync is disabled in demo mode" });

  after(pushAfterWorkout); // the routines of the gym plan

  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `DB unavailable: ${error}` }, { status: 503 });
  }

  // Vercel ends the request after maxDuration. A server of your own has no such limit.
  const until = process.env.VERCEL ? new Date(Date.now() + 200_000) : undefined;
  const run = await syncWaiting(sql, "cron", { until });
  if (run.did === "busy") return NextResponse.json({ ok: true, mode: "skipped", reason: "another sync is running", ran: 0 });
  if (run.did === "broke") return NextResponse.json({ ok: false, error: run.error, ran: run.ran }, { status: 500 });
  return NextResponse.json({ ok: true, mode: "inline", ran: run.ran, synced: run.synced });
}
