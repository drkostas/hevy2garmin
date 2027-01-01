/**
 * Demo-mode flag — mirrors the Python is_demo_mode(). When DEMO_MODE is truthy
 * the public demo is read-only: destructive/config-writing routes refuse with
 * 403 so visitors can browse without mutating the maintainer's data.
 */
export function demoMode(): boolean {
  const v = (process.env.DEMO_MODE ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

/** What a visitor of the demo reads after pressing something that would change or send. proxy.ts has the same words. */
export const DEMO_REFUSAL = "This is a demo with invented workouts, so it does not save or send anything.";
