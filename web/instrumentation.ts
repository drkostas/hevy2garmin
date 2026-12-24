/**
 * Moves the routine in Hevy on after a logged workout, without anybody opening a page. Only a server that
 * stays up can do this, so it is off until H2G_PLAN_EVERY_MINUTES is set.
 */
export async function register() {
  const every = Number(process.env.H2G_PLAN_EVERY_MINUTES);
  if (process.env.NEXT_RUNTIME !== "nodejs" || !(every >= 5)) return;
  const { pushNext } = await import("@/lib/gym-plan");
  setInterval(() => void pushNext().catch(() => null), every * 60_000).unref();
}
