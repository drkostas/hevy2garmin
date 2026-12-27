import { NextResponse } from "next/server";
import { fetchHevyRoutines } from "@/lib/hevy-routines";
import { demoMode } from "@/lib/demo";
import { drawnExercises, setsOf } from "@/lib/drawn-workouts";
import type { KeptExercise } from "@/lib/workout-sets";

// Reads live Hevy at request time — never at build. Read-only.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/hevy-routines — the user's Hevy routines (id, title, exercise count
 * and the planned sets, which the page draws).
 * Read-only. Degrades to an empty list + note when Hevy is unreachable.
 */
export async function GET() {
  // See /api/candidates: a demo has no Hevy connection to list from (#634).
  if (demoMode()) return NextResponse.json({ routines: [], demo: true });

  try {
    const routines = await fetchHevyRoutines();
    const items = routines.map((r) => ({
      id: String(r.id ?? ""),
      title: r.title ?? r.name ?? "Untitled routine",
      exercises: (r.exercises ?? []).length,
      sets: setsOf({ exercises: drawnExercises(r.exercises as unknown as KeptExercise[]) }),
    }));
    return NextResponse.json({ routines: items });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error, routines: [] }, { status: 200 });
  }
}
