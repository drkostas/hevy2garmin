import { NextResponse } from "next/server";
import { restoreNext, savePlanTime } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

/**
 * POST /api/plan/time
 * Body: { minutes: number | null } for the time of the next workout, where null is the planned time,
 * or { restore: true } to create the routine in Hevy again after the user deleted it there.
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const minutes = b.minutes as number | null, valid = minutes === null || (Number.isInteger(minutes) && minutes >= 15 && minutes <= 180);
  if (b.restore !== true && !valid) return NextResponse.json({ ok: false, error: "Give the minutes, from 15 to 180." }, { status: 400 });
  try {
    if (!(await (b.restore === true ? restoreNext() : savePlanTime(minutes)))) return NextResponse.json({ ok: false, error: "Saved here, but Hevy did not take it yet. The page tries again by itself." }, { status: 502 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "This was not saved. Try again." }, { status: 500 });
  }
}
