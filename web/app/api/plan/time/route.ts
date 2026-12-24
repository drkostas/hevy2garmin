import { NextResponse } from "next/server";
import { nextTime, restoreNext, savePlanTime } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** GET /api/plan/time gives the next workout, the minutes that the user chose for it, and whether it is in Hevy. */
export async function GET() {
  try {
    const next = await nextTime();
    return next ? NextResponse.json({ ok: true, ...next }) : no("There is no plan yet.", 404);
  } catch {
    return no("The plan cannot be read now.", 500);
  }
}

/**
 * POST /api/plan/time
 * Body: { minutes: number | null, turn?: string } for the time of the next workout, where null is the planned time
 * and `turn` is the workout that the answer belongs to, or { restore: true } to create the routine in Hevy again
 * after the user deleted it there.
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const minutes = b.minutes as number | null, valid = minutes === null || (Number.isInteger(minutes) && minutes >= 15 && minutes <= 180);
  if (b.restore !== true && !valid) return no("Give the minutes, from 15 to 180.", 400);
  if (b.turn !== undefined && typeof b.turn !== "string") return no("The turn is not a text.", 400);
  try {
    const done = b.restore === true ? ((await restoreNext()) ? "saved" : "waiting") : await savePlanTime(minutes, b.turn as string | undefined);
    if (done === "over") return no("This workout is not the next one any more.", 409);
    if (done === "waiting") return no("Saved here, but Hevy did not take it yet. The page tries again by itself.", 502);
    return NextResponse.json({ ok: true });
  } catch {
    return no("This was not saved. Try again.", 500);
  }
}
