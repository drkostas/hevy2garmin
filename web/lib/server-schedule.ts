/**
 * The sync schedule of a self-hosted server whose own scheduler calls /api/cron/sync
 * (H2G_SERVER_SYNC_SCHEDULE, e.g. "every 2 hours").
 *
 * The switch and the interval in Settings belong to the timer on Vercel (lib/scheduled-sync.ts), which
 * a server of your own does not have. With this set, the pages show the schedule the server runs.
 */
export function serverSyncSchedule(): string | null {
  const s = process.env.H2G_SERVER_SYNC_SCHEDULE?.trim();
  return s ? s : null;
}
