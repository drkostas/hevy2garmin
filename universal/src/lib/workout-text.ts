import type { BadgeTone } from "soma-style";

const BADGES: Record<string, { label: string; tone: BadgeTone }> = {
  success: { label: "Uploaded", tone: "success" },
  manual: { label: "Marked synced", tone: "warm" },
  skipped: { label: "Skipped", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

/** The badge of a finished workout, the same on every screen and on the web page. */
export function workoutBadge(status: string): { label: string; tone: BadgeTone } {
  return BADGES[status] ?? { label: status, tone: "neutral" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day of a workout and its calories, each only when the server knows it. */
export function workoutLine(w: { synced_at: string | null; calories: number | null }): string {
  const day = w.synced_at ? new Date(w.synced_at) : null;
  return [
    day && !Number.isNaN(day.getTime()) ? `${MONTHS[day.getMonth()]} ${day.getDate()}` : null,
    w.calories ? `${w.calories} kcal` : null,
  ].filter(Boolean).join(" · ") || "—";
}
