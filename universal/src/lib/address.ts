/** The pages of the website. Somebody copies the address from a browser, and then it ends with one of them. */
const PAGE = /\/(dashboard|login|setup|settings|workouts|routines|mappings)(\/.*)?$/;
/** Numbers and names that only exist inside a home, an office or a private network. */
const INSIDE = [/^(10|127)\.\d+\.\d+\.\d+$/, /^192\.168\.\d+\.\d+$/, /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/, /^[^.:]+$/, /\.(local|lan|home|internal)$/];

/**
 * The server that somebody means with what they typed. Without a scheme it is https, or http inside a
 * home network. Plain http anywhere else is refused, because the password would travel in the open.
 */
export function addressOf(typed: string): { base: string } | { error: string } {
  const text = typed.trim();
  if (!text) return { error: "Type the address of your hevy2garmin." };
  const scheme = /^([a-z][a-z\d+.-]*):\/\//i.exec(text)?.[1].toLowerCase();
  let url: URL;
  try {
    url = new URL(scheme ? text : `https://${text}`);
  } catch {
    return { error: "This is not the address of a website. It looks like my-hevy2garmin.vercel.app." };
  }
  if (scheme && scheme !== "http" && scheme !== "https") return { error: "The address of a website begins with https." };
  const inside = INSIDE.some((known) => known.test(url.hostname));
  if (scheme === "http" && !inside) return { error: "This address begins with http, so others could read your password on the way. Use the one that begins with https." };
  const path = url.pathname.replace(PAGE, "").replace(/\/+$/, "");
  return { base: `${scheme ?? (inside ? "http" : "https")}://${url.host}${path}` };
}
