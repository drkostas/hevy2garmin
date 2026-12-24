import { NextResponse } from "next/server";
import { isReason, savePlanReplacement } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

/**
 * POST /api/plan/replace
 * Body: { workout: number, from: string, to: string, reason: "busy" | "missing" | "disliked" }
 *
 * The reason is required, because only the user knows it. `busy` counts for one time.
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (!Number.isInteger(b.workout) || typeof b.from !== "string" || typeof b.to !== "string" || !isReason(b.reason)) return NextResponse.json({ ok: false, error: "Name the workout, both exercises and the reason." }, { status: 400 });
  try {
    if (!(await savePlanReplacement(b.workout as number, b.from, b.to, b.reason))) return NextResponse.json({ ok: false, error: "The planner does not offer this exercise here." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
