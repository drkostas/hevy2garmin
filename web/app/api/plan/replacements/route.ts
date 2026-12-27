import { NextResponse } from "next/server";
import { demoMode } from "@/lib/demo";
import { demoReplacements } from "@/lib/demo-plan";
import { planReplacements } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

/** GET /api/plan/replacements?workout=1&from=Squat: exercises for the same muscles. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, workout = Number(q.get("workout")), from = q.get("from");
  if (!from || !Number.isInteger(workout)) return NextResponse.json({ ok: false, error: "Name the workout and the exercise." }, { status: 400 });
  try {
    const list = demoMode() ? demoReplacements(workout, from) : await planReplacements(workout, from);
    return NextResponse.json({ ok: true, replacements: list.map((l) => ({ name: l.name, title: l.title })) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
