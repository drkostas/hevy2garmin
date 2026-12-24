/**
 * The server-side half of the Worker block.
 *
 * With H2G_DIRECT_GARMIN_LOGIN on, no fetch from this server may reach a
 * Cloudflare Worker (*.workers.dev), whichever code path makes it. The login
 * routes already never call one (lib/garmin-login-worker.ts); this catches the
 * paths nobody has reviewed yet, such as one a later change or a dependency adds. It wraps
 * the global fetch once at server start (instrumentation.ts) and throws before
 * any byte is sent. Redirects are followed here, one hop at a time, so that each
 * target is checked too. The browser half is the Content-Security-Policy header
 * set in proxy.ts.
 */
import { directGarminLogin } from "./direct-login-flag";

type Fetch = typeof fetch;

const MARK = Symbol.for("h2g.workerBlock");
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 20; // the limit in the fetch standard

export function isWorkerHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  return h === "workers.dev" || h.endsWith(".workers.dev");
}

function refuseWorker(url: URL): void {
  if (isWorkerHost(url.hostname)) {
    throw new Error(`H2G_DIRECT_GARMIN_LOGIN blocks requests to ${url.hostname}: this server never contacts a Cloudflare Worker.`);
  }
}

/** A Request stays as it is. Anything else becomes the string fetch would make of it, once,
    so the address that is checked is the address that is sent. */
function normalize(input: unknown): Request | string {
  if (input instanceof Request) return input;
  const text = String(input);
  // A Request from a polyfill or another realm is no URL as a string; it has its address in `url`.
  if (!URL.canParse(text) && input && typeof input === "object" && "url" in input) return input as Request;
  return text;
}

/** fetch with `redirect: "follow"`, done here by the rules of the fetch standard,
    because the built-in one does not show the hops. */
async function followChecked(send: Fetch, target: Request | string, init: RequestInit | undefined, start: URL): Promise<Response> {
  const request = typeof target === "string" ? null : target;
  // Sending a Request uses up its body; a 307 or 308 needs it again.
  const spare = request?.body && init?.body == null ? request.clone() : null;
  const headers = new Headers(init?.headers ?? request?.headers);
  let method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  let body: BodyInit | null = init?.body ?? null;
  let hasSpare = spare !== null;
  let url = start;

  let res = await send(target, { ...init, redirect: "manual" });
  for (let hops = 0; ; hops++) {
    const location = REDIRECT_STATUS.has(res.status) ? res.headers.get("location") : null;
    if (location === null) {
      if (hops > 0) Object.defineProperty(res, "redirected", { value: true });
      return res;
    }
    await res.body?.cancel();
    if (hops === MAX_REDIRECTS) throw new TypeError("fetch failed: too many redirects");
    const next = new URL(location, url);
    if (next.protocol !== "http:" && next.protocol !== "https:") {
      throw new TypeError(`fetch failed: redirect to ${next.protocol} is not allowed`);
    }
    refuseWorker(next);

    if ((res.status === 303 && method !== "GET" && method !== "HEAD") || (res.status <= 302 && method === "POST")) {
      method = "GET";
      body = null;
      hasSpare = false;
      for (const h of ["content-encoding", "content-language", "content-length", "content-location", "content-type"]) headers.delete(h);
    } else if (hasSpare && spare) {
      body = await spare.arrayBuffer();
      hasSpare = false;
    } else if (body && typeof body === "object" && Symbol.asyncIterator in body) {
      throw new TypeError("fetch failed: a streamed body cannot be sent again after a redirect");
    }
    if (next.origin !== url.origin) {
      for (const h of ["authorization", "proxy-authorization", "cookie", "host"]) headers.delete(h);
    }
    url = next;
    res = await send(url.href, { ...init, method, headers, body, signal: init?.signal ?? request?.signal, redirect: "manual" });
  }
}

/** Install the guard on `target` (globalThis by default). Returns whether it is active. */
export function installWorkerBlock(target: { fetch: Fetch } = globalThis): boolean {
  if (!directGarminLogin()) return false;
  const current = target.fetch as Fetch & { [MARK]?: true };
  if (current[MARK]) return true;
  const guarded = (async (input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) => {
    const request = normalize(input);
    const address = typeof request === "string" ? request : request.url;
    // Not an absolute URL: it cannot leave the server; let fetch report it as usual.
    if (!URL.canParse(address)) return current(request, init);
    const url = new URL(address);
    refuseWorker(url);
    const mode = init?.redirect ?? (typeof request === "string" ? "follow" : request.redirect);
    if (mode === "manual" || mode === "error") return current(request, init);
    return followChecked(current, request, init, url);
  }) as Fetch & { [MARK]?: true };
  guarded[MARK] = true;
  target.fetch = guarded;
  return true;
}
