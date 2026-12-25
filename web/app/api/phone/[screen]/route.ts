import { NextResponse, type NextRequest } from "next/server";
import { databaseNotAnswering } from "@/lib/db-down";
import { oneWorkout, SCREENS } from "@/lib/look/phone";

// Reads the database for each request, never at build.
export const dynamic = "force-dynamic";

/** The answers for the phone app, at /api/phone/start, /workouts, /workout?id=…, /exercises and /settings. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  try {
    if (screen === "workout") {
      const one = await oneWorkout(req.nextUrl.searchParams.get("id") ?? "");
      return one ? NextResponse.json(one) : NextResponse.json({ error: "There is no workout with this id" }, { status: 404 });
    }
    if (!Object.hasOwn(SCREENS, screen)) return NextResponse.json({ error: "There is no such screen" }, { status: 404 });
    return NextResponse.json(await SCREENS[screen as keyof typeof SCREENS]());
  } catch (error) {
    return databaseNotAnswering(`phone/${screen}`, error);
  }
}
