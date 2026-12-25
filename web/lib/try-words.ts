/** What the page for a visitor says at each step (#910). */

export interface OfferedWorkout {
  id: string;
  title: string;
  start: string;
  end: string | null;
  exercises: number;
  sets: number;
}

/** What /api/try/me answers. */
export interface Visitor {
  hevy: { username: string | null } | null;
  garmin: boolean;
  workouts: OfferedWorkout[];
}
export const NOBODY: Visitor = { hevy: null, garmin: false, workouts: [] };

/** How a send ended, as /api/try/send says it. */
export interface Sent {
  status: "sent" | "already_there" | "processing";
  url: string | null;
  title: string;
}

export function tryTitle(who: Visitor, sending: boolean, sent: Sent | null): { title: string; under: string } {
  if (sending) return { title: "On its way to Garmin", under: "Garmin can take a minute to make an activity of it." };
  if (sent?.status === "sent") return { title: "It is on Garmin", under: `Garmin Connect shows ${sent.title} beside your other activities now.` };
  if (sent?.status === "already_there") return { title: "Garmin has it already", under: `An activity stands at the time of ${sent.title}, so nothing was sent and nothing changed.` };
  if (sent) return { title: "Garmin has it and still works on it", under: `Look in Garmin Connect in a few minutes. Please do not send ${sent.title} again before that.` };
  if (who.hevy && who.garmin) return { title: "Choose the workout to send", under: "It goes to your Garmin account when you press the button, and not before." };
  if (who.hevy) return { title: "Now sign in to Garmin", under: `Hevy knows you${who.hevy.username ? ` as ${who.hevy.username}` : ""}, and your last workouts stand below.` };
  return { title: "Try it with your own workout", under: "hevy2garmin reads your last five workouts from Hevy and sends the one you choose to your Garmin account." };
}

/** What Hevy's page said on the way back, as `?hevy=` in the address. */
export function backFromHevy(said: string | null): string | null {
  if (said === "refused") return "You did not allow it in Hevy, so nothing was read.";
  if (said === "failed") return "The sign-in with Hevy did not work. Please try again.";
  return null;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Tue 22 Dec, 18:05, 4 exercises, 15 sets, 56 min" in the visitor's own zone and way of writing dates. */
export function offeredFacts(w: OfferedWorkout, locale?: string, timeZone?: string): string {
  const start = new Date(w.start);
  const minutes = w.end ? Math.round((Date.parse(w.end) - start.getTime()) / 60_000) : NaN;
  return [
    Number.isNaN(start.getTime())
      ? null
      : start.toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone }),
    count(w.exercises, "exercise"),
    count(w.sets, "set"),
    minutes > 0 ? `${minutes} min` : null,
  ]
    .filter(Boolean)
    .join(", ");
}
