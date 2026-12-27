/** What a sync said when it failed, in two short lines for the cloud and one sentence for the page. */
export interface Problem {
  lines: [string, string];
  sentence: string;
}

const KNOWN: Array<[RegExp, Problem]> = [
  [/consent/i, { lines: ["Garmin wants", "your consent"], sentence: "Garmin takes uploads only after you allow them. Allow them in your Garmin Connect settings, and try again." }],
  [/\b429\b|rate.?limit|too many/i, { lines: ["Garmin asked", "to wait"], sentence: "Garmin takes no more uploads for now. Try again in an hour." }],
  [/\b40[13]\b|unauthori[sz]ed|forbidden|login|oauth|\btoken\b|session/i, { lines: ["Garmin wants", "a new sign-in"], sentence: "Your sign-in at Garmin has ended. Connect Garmin again in the settings, and try again." }],
  [/hevy/i, { lines: ["Hevy", "did not answer"], sentence: "The workout could not be read from Hevy. Try again in a few minutes." }],
  [/timed? ?out|fetch failed|network|econn|enotfound|\b5\d\d\b|socket/i, { lines: ["Garmin", "did not answer"], sentence: "Garmin did not answer. Try again in a few minutes." }],
];

export function problemOf(status: string, text: string | null): Problem {
  if (status === "needs_review") {
    return {
      lines: ["Nobody knows", "if it arrived"],
      sentence: "Garmin took the file and never said what became of it. Look for the workout in Garmin Connect, or let hevy2garmin look.",
    };
  }
  const known = KNOWN.find(([pattern]) => pattern.test(text ?? ""));
  return known ? known[1] : { lines: ["Garmin", "did not take it"], sentence: "Garmin did not take the workout. You can try again, or add it yourself." };
}
