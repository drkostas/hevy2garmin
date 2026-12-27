import { NextResponse } from "next/server";
import { restoreNext } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** POST /api/plan/restore creates the routines in Hevy again that the user deleted there. */
export async function POST() {
  try {
    return (await restoreNext()) ? NextResponse.json({ ok: true }) : no("Hevy did not take them yet. The page tries again by itself.", 502);
  } catch {
    return no("This was not saved. Try again.", 500);
  }
}
