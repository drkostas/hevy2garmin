import { useSyncExternalStore } from "react";
import { addressOf } from "./address";
import { errorText, wordsOf } from "./error-text";
import { keepAddress, readAddress } from "./kept-address";

/**
 * The one hevy2garmin that this app shows, and whether somebody is signed in there. The sign-in is the
 * website's own cookie. The phone keeps it, as a browser does, and sends it with every question.
 */
interface Server {
  base: string | null;
  open: boolean;
}

/** A build for one server knows its address already. */
const BUILT_IN = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") || null;

const address = readAddress() ?? BUILT_IN;
// The first question says whether the sign-in still counts.
let now: Server = { base: address, open: address !== null };
const listeners = new Set<() => void>();
function change(next: Partial<Server>): void {
  now = { ...now, ...next };
  listeners.forEach((tell) => tell());
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
const read = () => now;
export const useServer = (): Server => useSyncExternalStore(subscribe, read, read);

export interface Said {
  status: number;
  ok: boolean;
  /** What the answer holds, or null when it is not one of hevy2garmin's. */
  data: unknown;
}

async function request(base: string, path: string, body?: object): Promise<Said> {
  const res = await fetch(`${base}${path}`, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, ok: res.ok, data: await res.json().catch(() => null) };
}

/** Answers from before, so a screen that opens again has something to show at once. */
export const kept = new Map<string, { data: unknown; at: number }>();

/** Asks the server, or sends it something. Where the sign-in does not count any more, the app asks for it. */
export async function ask(path: string, body?: object): Promise<Said> {
  const said = await request(now.base ?? "", path, body);
  if (said.status === 401) change({ open: false });
  return said;
}

const silent = (base: string) => `Nothing answers at ${base}. Look at the address, and at the internet of your phone.`;

/** Signs in with what somebody typed. The answer is what went wrong, or null. */
export async function signIn(typed: string, password: string): Promise<string | null> {
  const meant = addressOf(typed);
  if ("error" in meant) return meant.error;
  const { base } = meant;
  try {
    const login = await request(base, "/api/login", { password });
    const known = login.data !== null && typeof login.data === "object" && ("ok" in login.data || "error" in login.data);
    if (!known) return `There is no hevy2garmin at ${base}.`;
    if (login.status === 401) return "This is not the password of your hevy2garmin.";
    if (!login.ok) return errorText(login.status, login.data);

    const first = await request(base, "/api/phone/start");
    if (first.status === 404) return "Your hevy2garmin is older than this app. Update the website, and sign in again.";
    if (first.status === 401) return wordsOf(first.data) ?? "Your phone did not keep the sign-in. Try it again.";
    kept.clear();
    if (first.ok) kept.set("start", { data: first.data, at: Date.now() });
  } catch {
    return silent(base);
  }
  keepAddress(base);
  change({ base, open: true });
  return null;
}

/** Back to the page with the address, for a server that has moved or does not answer. */
export const changeAddress = (): void => change({ open: false });

/** Signs out. The address stays for the next time. The answer is what went wrong, or null. */
export async function signOut(): Promise<string | null> {
  const base = now.base ?? "";
  try {
    const { ok, status, data } = await request(base, "/api/logout", {});
    if (!ok) return errorText(status, data);
  } catch {
    // Only the server can end the sign-in, so without it the phone would come back signed in.
    return `${silent(base)} You are still signed in.`;
  }
  kept.clear();
  change({ open: false });
  return null;
}
