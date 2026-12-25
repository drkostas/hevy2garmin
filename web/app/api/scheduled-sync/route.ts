import { after, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { pushAfterWorkout } from "@/lib/gym-plan";
import { runScheduledSync } from "@/lib/scheduled-sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** A run may take several workouts, and Garmin needs a while for each one. */
export const maxDuration = 300;

/** What Vercel's timer writes into the header `ce-type` of its call. */
const TIMER = "com.vercel.schedule.";

/**
 * POST /api/scheduled-sync, called by Vercel's timer every half hour (vercel.json).
 *
 * On Vercel the route has no public address, because its only trigger is the timer. Off Vercel it does
 * not exist, and a server of your own calls /api/cron/sync. A call that is not from the timer could do
 * no more than what the timer does anyway, which is the sync that is due.
 */
export async function POST(request: Request) {
  if (!process.env.VERCEL) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!request.headers.get("ce-type")?.startsWith(TIMER)) return NextResponse.json({ error: "Only the timer calls this." }, { status: 400 });
  if (demoMode()) return NextResponse.json({ did: "demo" });

  try {
    const run = await runScheduledSync(getDb());
    if (run.did === "ran") after(pushAfterWorkout); // the routines of the gym plan
    // One line for the log on Vercel. It holds numbers and never a workout's name.
    console.log(`[scheduled-sync] ${JSON.stringify(run)}`);
    return NextResponse.json(run, { status: run.did === "broke" ? 500 : 200 });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[scheduled-sync] ${error}`);
    return NextResponse.json({ error }, { status: 500 });
  }
}
