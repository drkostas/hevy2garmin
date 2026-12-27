import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { makeDraft, takeDraft } from "@/lib/gym-plan";
import { wishesOf } from "@/lib/gym-wishes";
import { loadWeightUnit } from "@/lib/weight-unit-settings";

export const dynamic = "force-dynamic";
/** The planner looks for the best week for some seconds. */
export const maxDuration = 60;

const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** POST /api/plan/draft with the answers of the page makes a draft and leaves the present plan as it is. */
export async function POST(request: Request) {
  try {
    const wishes = wishesOf(await request.json().catch(() => null), await loadWeightUnit(getDb()));
    if (!wishes) return no("Choose one of the offered answers for each question.", 400);
    const reason = await makeDraft(wishes);
    return reason ? no(reason, 409) : NextResponse.json({ ok: true });
  } catch (err) {
    console.error("No plan could be made", err instanceof Error ? err.message : err);
    return no("The plan could not be made. Try again.", 500);
  }
}

/** PUT /api/plan/draft takes the draft as the plan. */
export async function PUT() {
  try {
    return (await takeDraft()) ? NextResponse.json({ ok: true }) : no("There is no new plan to take. Answer the questions again.", 409);
  } catch {
    return no("This was not saved. Try again.", 500);
  }
}
