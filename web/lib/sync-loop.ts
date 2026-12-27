/**
 * Pure reducer for the dashboard live sync loop — ports the Python syncNow()
 * client loop over /api/sync-one. Kept free of fetch/DOM so it can be unit
 * tested exhaustively; the SyncLoop component drives it.
 *
 * Each step feeds the HTTP status + the SyncOneResult of one /api/sync-one call
 * and returns the next state plus whether the loop should continue. The loop
 * terminates on: nothing-left (status "none"), unauthorized (401), a busy claim
 * (dedupDecision "claim_lost"), any error, or a caught network failure.
 */

export interface SyncOneLike {
  status?: "synced" | "skipped" | "deferred" | "dry_run" | "none" | "error";
  remaining?: number;
  dedupDecision?: string;
  workout?: { title?: string | null } | null;
  garminActivityId?: number | null;
  error?: string | null;
}

export type ErrorKind = "consent" | "hevy_key" | "garmin_auth" | "generic" | "unauthorized";

export interface LoopState {
  started: boolean;
  total: number;
  synced: number;
  skipped: number;
  remaining: number;
  currentTitle: string | null;
  done: boolean;
  message: string | null;
  errorKind: ErrorKind | null;
}

export const initialLoopState: LoopState = {
  started: false,
  total: 0,
  synced: 0,
  skipped: 0,
  remaining: 0,
  currentTitle: null,
  done: false,
  message: null,
  errorKind: null,
};

/** Classify an /api/sync-one error string into an actionable branch. */
export function classifyError(error: string): ErrorKind {
  if (/consent|upload consent/i.test(error)) return "consent";
  if (/Hevy API key/i.test(error)) return "hevy_key";
  if (/login failed|\bauth\b|oauth|\btoken\b/i.test(error)) return "garmin_auth";
  return "generic";
}

/** Percent complete (0–100) for the progress bar. */
export function loopPercent(s: LoopState): number {
  if (!s.total) return 0;
  return Math.min(100, Math.round(((s.synced + s.skipped) / s.total) * 100));
}

export interface StepInput {
  httpStatus: number;
  result: SyncOneLike;
}

export interface StepOutput {
  state: LoopState;
  cont: boolean;
}

/** Advance the loop one iteration. */
export function stepLoop(prev: LoopState, input: StepInput): StepOutput {
  const { httpStatus, result } = input;
  const s = { ...prev };

  // Unauthorized live sync → stop and prompt to sign in.
  if (httpStatus === 401) {
    return { state: { ...s, done: true, errorKind: "unauthorized", message: "Sign in to sync." }, cont: false };
  }
  // Any non-OK HTTP → stop with the server message.
  if (httpStatus >= 400) {
    return {
      state: { ...s, done: true, errorKind: "generic", message: result.error ?? `Sync failed (${httpStatus}).` },
      cont: false,
    };
  }

  const status = result.status;
  const remaining = typeof result.remaining === "number" ? result.remaining : s.remaining;

  if (status === "error") {
    const kind = classifyError(result.error ?? "");
    return { state: { ...s, done: true, errorKind: kind, message: result.error ?? "Sync error." }, cont: false };
  }
  if (result.dedupDecision === "claim_lost") {
    return { state: { ...s, done: true, message: "Another sync is already running." }, cont: false };
  }
  if (status === "none") {
    return { state: { ...s, remaining: 0, done: true, message: "All caught up." }, cont: false };
  }

  if (status === "synced") {
    s.synced += 1;
    s.currentTitle = result.workout?.title ?? s.currentTitle;
  } else if (status === "skipped" || status === "deferred") {
    s.skipped += 1;
    s.currentTitle = result.workout?.title ?? s.currentTitle;
  }
  // Seed the total from the first productive iteration (done + remaining).
  if (!s.started && (status === "synced" || status === "skipped" || status === "deferred")) {
    s.started = true;
    s.total = s.synced + s.skipped + remaining;
  }
  s.remaining = remaining;

  // Keep going while work remains; otherwise finish.
  if (remaining > 0) return { state: s, cont: true };
  return { state: { ...s, done: true, message: "All caught up." }, cont: false };
}

/** Sends one request to the server, with the address and the sign-in of whoever asks. */
export type Post = (path: string, body: object) => Promise<{ status: number; data: unknown }>;

/** So many steps at most, so a server that never says "none" cannot keep a run going. */
const MOST = 500;

/**
 * Sends every workout that waits, one after the other, and tells `show` about each step. The website and
 * the phone app both press "Sync now" through this. `stopped` is asked before each workout.
 */
export async function sendAll({ post, show, stopped }: { post: Post; show: (now: LoopState) => void; stopped: () => boolean }): Promise<LoopState> {
  let now: LoopState = { ...initialLoopState };
  show(now);
  for (let i = 0; i < MOST; i++) {
    if (stopped()) {
      now = { ...now, done: true, message: `Stopped after ${now.synced + now.skipped}. The others still wait.` };
      break;
    }
    try {
      const { status, data } = await post("/api/sync-one?live=1&batch=1", { live: 1 });
      const step = stepLoop(now, { httpStatus: status, result: (data ?? {}) as SyncOneLike });
      now = step.state;
      show(now);
      if (!step.cont) break;
    } catch (err) {
      now = { ...now, done: true, errorKind: "generic", message: err instanceof Error ? err.message : "Network error." };
      break;
    }
  }
  show(now);
  // One row in the list of syncs for the whole run. /api/sync-one is asked once for every workout, so the
  // totals go once, here, where the run ends (#611). The sync itself is over by then, so a row that could
  // not be written is never told as a sync that failed.
  await post("/api/sync-run", { synced: now.synced, skipped: now.skipped, failed: now.errorKind ? 1 : 0 }).catch(() => {});
  return now;
}

/** Human message for an error kind (with an actionable hint). */
export function errorHint(kind: ErrorKind): string {
  switch (kind) {
    case "consent":
      return "Garmin needs upload consent. Enable third-party uploads in your Garmin Connect settings, then retry.";
    case "hevy_key":
      return "Your Hevy API key looks expired. Update it on Setup, then retry.";
    case "garmin_auth":
      return "Garmin sign-in expired. Reconnect Garmin on Setup, then retry.";
    case "unauthorized":
      return "Sign in to run a sync.";
    default:
      return "Something went wrong during the sync.";
  }
}

/**
 * What the panel says when a run stops on an error. The three known kinds have
 * a hint that tells the user what to do, so the raw text adds nothing. The
 * generic kind has no such hint, and the server message is the only clue to
 * what failed, so it stays (#715).
 */
export function errorText(kind: ErrorKind, message: string | null): string {
  const hint = errorHint(kind);
  if (kind !== "generic" || !message) return hint;
  return `${hint} ${message}`;
}
