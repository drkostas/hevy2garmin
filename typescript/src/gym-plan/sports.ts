/** The sports that tire the legs, by Garmin's names, with the words of a page. */
const SPORTS: [RegExp, string][] = [[/running/, "ran"], [/kite/, "went kitesurfing"], [/snowboard/, "went snowboarding"], [/skiing/, "skied"], [/cycling|biking/, "cycled"]];
/** "ran" for "trail_running", and nothing for a sport that is not for the legs. */
export const didSport = (sport: string): string | undefined => SPORTS.find(([name]) => name.test(sport))?.[1];

/** "27 Dec at 18:40", the same on every server, because a routine in Hevy is written again when one letter changes. */
export function untilText(when: string, timeZone: string | undefined): string {
  const at = new Date(when), part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(at);
  return `${part({ day: "numeric", month: "short" })} at ${part({ hour: "2-digit", minute: "2-digit" })}`;
}
