import { NextResponse } from "next/server";
import { saveLighter } from "@/lib/gym-plan";

export const dynamic = "force-dynamic";

const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** POST /api/plan/lighter with { from: string, take: boolean } takes the present lighter week or trains as usual in it. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { from?: unknown; take?: unknown } | null;
  if (typeof b?.from !== "string" || typeof b.take !== "boolean") return no("Name the week and the choice.", 400);
  try {
    return (await saveLighter(b.from, b.take)) ? NextResponse.json({ ok: true }) : no("This lighter week is over.", 409);
  } catch {
    return no("This was not saved. Try again.", 500);
  }
}
