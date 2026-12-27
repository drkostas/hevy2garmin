import { NextResponse } from "next/server";
import { setNext } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** POST /api/plan/hevy with { on: boolean } keeps the routines of the plan in Hevy, or stops that. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { on?: unknown } | null;
  if (typeof b?.on !== "boolean") return no("Say on or off.", 400);
  try {
    return (await setNext(b.on)) ? NextResponse.json({ ok: true }) : no("Hevy did not take the routines yet. The page tries again by itself.", 502);
  } catch {
    return no("This was not saved. Try again.", 500);
  }
}
