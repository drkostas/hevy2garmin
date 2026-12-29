import { withBasePath } from "./base-path";

type Answer<T> = Partial<T> & { error?: string; code?: string };

export const NO_ANSWER = "The server did not answer. Please try again in a moment.";

/** One question of a visitor's page to the server. A refusal always has an `error` in words. */
export async function ask<T>(path: string, body?: unknown): Promise<Answer<T> & { ok: boolean }> {
  const res = await fetch(withBasePath(path), body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const said = (await res.json().catch(() => ({}))) as Answer<T>;
  return { ...said, ok: res.ok, ...(res.ok ? {} : { error: said.error ?? `The server answered with an error (${res.status}).` }) };
}
