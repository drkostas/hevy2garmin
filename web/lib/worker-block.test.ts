import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join, relative } from "node:path";
import { NextRequest } from "next/server";
import { installWorkerBlock, isWorkerHost } from "./worker-block";
import { proxy, DIRECT_LOGIN_CSP } from "../proxy";

/**
 * The Worker block (H2G_DIRECT_GARMIN_LOGIN). Three guards, tested here:
 * the server-side fetch block, the browser-side CSP header, and an inventory of
 * every *.workers.dev address in the app and its Garmin dependencies, which
 * fails as soon as a code change or a dependency bump adds a new one.
 */

const ENV = { ...process.env };
beforeEach(() => {
  delete process.env.H2G_DIRECT_GARMIN_LOGIN;
});
afterEach(() => {
  process.env = { ...ENV };
  vi.unstubAllGlobals();
});

describe("isWorkerHost", () => {
  it.each([
    ["garmin-auth-sso.gkos.workers.dev", true],
    ["HEVY2GARMIN-EXCHANGE-DI.gkos.workers.dev.", true],
    ["workers.dev", true],
    ["sso.garmin.com", false],
    ["diauth.garmin.com", false],
    ["workers.dev.example.com", false],
    ["notworkers.dev", false],
  ])("%s → %s", (host, blocked) => {
    expect(isWorkerHost(host)).toBe(blocked);
  });
});

describe("the server-side fetch block", () => {
  it("is not installed while the flag is off", () => {
    const target = { fetch: vi.fn() as unknown as typeof fetch };
    expect(installWorkerBlock(target)).toBe(false);
  });

  it("refuses any *.workers.dev request before it is sent, and passes everything else", async () => {
    process.env.H2G_DIRECT_GARMIN_LOGIN = "true";
    const inner = vi.fn(async () => new Response("ok"));
    const target = { fetch: inner as unknown as typeof fetch };
    expect(installWorkerBlock(target)).toBe(true);

    for (const url of [
      "https://garmin-auth-sso.gkos.workers.dev/login",
      new URL("https://hevy2garmin-exchange-di.gkos.workers.dev/exchange"),
      new Request("https://some-new-worker.example.workers.dev/"),
    ]) {
      await expect(target.fetch(url as never, { method: "POST" })).rejects.toThrow(/H2G_DIRECT_GARMIN_LOGIN blocks/);
    }
    expect(inner).not.toHaveBeenCalled();

    await target.fetch("https://sso.garmin.com/mobile/sso/en/sign-in");
    await target.fetch("https://notworkers.dev/");
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("checks what fetch would make of any other input", async () => {
    process.env.H2G_DIRECT_GARMIN_LOGIN = "true";
    const inner = vi.fn(async (_input: unknown) => new Response("ok"));
    const target = { fetch: inner as unknown as typeof fetch };
    installWorkerBlock(target);
    const worker = "https://w.example.workers.dev/";

    for (const input of [
      { href: worker, toString: () => worker }, // a URL from a polyfill or another realm
      { url: "https://sso.garmin.com/", toString: () => worker }, // fetch goes by the string
      { url: worker }, // a Request from a polyfill
    ]) {
      await expect(target.fetch(input as never)).rejects.toThrow(/H2G_DIRECT_GARMIN_LOGIN blocks/);
    }
    expect(inner).not.toHaveBeenCalled();

    // Turned into a string once, so a second reading cannot name another host.
    let reads = 0;
    await target.fetch({ toString: () => (reads++ ? worker : "https://sso.garmin.com/") } as never);
    expect(inner.mock.calls[0][0]).toBe("https://sso.garmin.com/");
  });

  it("installs once, however often register() runs", () => {
    process.env.H2G_DIRECT_GARMIN_LOGIN = "true";
    const target = { fetch: vi.fn() as unknown as typeof fetch };
    installWorkerBlock(target);
    const once = target.fetch;
    installWorkerBlock(target);
    expect(target.fetch).toBe(once);
  });
});

describe("redirects, with the real fetch", () => {
  let server: Server;
  let other: Server;
  let base: string;
  let otherBase: string;
  let guarded: typeof fetch;

  /** Redirects /<status>?to=<url>; every other path answers with what arrived. */
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url!, "http://h");
    const status = Number(url.pathname.slice(1));
    let body = "";
    for await (const chunk of req) body += chunk;
    if (url.pathname === "/loop") return void res.writeHead(302, { location: "/loop" }).end();
    if (status) return void res.writeHead(status, { location: url.searchParams.get("to")! }).end();
    res.end(JSON.stringify({ method: req.method, body, auth: req.headers.authorization ?? null, cookie: req.headers.cookie ?? null, type: req.headers["content-type"] ?? null }));
  };
  const listen = async (s: Server) => {
    await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };

  beforeEach(async () => {
    process.env.H2G_DIRECT_GARMIN_LOGIN = "true";
    server = createServer(handle);
    other = createServer(handle);
    [base, otherBase] = await Promise.all([listen(server), listen(other)]);
    const target = { fetch: globalThis.fetch };
    installWorkerBlock(target);
    guarded = target.fetch;
  });
  afterEach(() => {
    for (const s of [server, other]) {
      s.closeAllConnections();
      s.close();
    }
  });
  const to = (status: number, url: string) => `${base}/${status}?to=${encodeURIComponent(url)}`;

  it.each([301, 302, 303, 307, 308])("refuses a %i to a Worker, also behind another redirect", async (status) => {
    const worker = to(status, "https://w.example.workers.dev/");
    await expect(guarded(worker)).rejects.toThrow(/H2G_DIRECT_GARMIN_LOGIN blocks/);
    await expect(guarded(to(302, worker))).rejects.toThrow(/H2G_DIRECT_GARMIN_LOGIN blocks/);
  });

  it.each([301, 302, 303, 307, 308])("follows any other %i as the built-in fetch does", async (status) => {
    const calls: [() => string | Request, RequestInit?][] = [
      [() => to(status, "/end")],
      [() => to(status, "/end"), { method: "POST", body: new URLSearchParams({ a: "1" }), headers: { authorization: "x", cookie: "c=1" } }],
      [() => to(status, `${otherBase}/end`), { method: "POST", body: "text", headers: { authorization: "x", cookie: "c=1" } }],
      [() => to(status, "/end"), { method: "PUT", body: "text" }],
      [() => new Request(to(status, to(status, "/end")), { method: "POST", body: "from a Request" })],
    ];
    for (const [input, init] of calls) {
      const [ours, builtIn] = [await guarded(input(), init), await fetch(input(), init)];
      expect(await ours.json()).toEqual(await builtIn.json());
      expect([ours.status, ours.url, ours.redirected]).toEqual([builtIn.status, builtIn.url, builtIn.redirected]);
    }
  });

  it("leaves redirect: manual and error to the caller, and stops a loop", async () => {
    const url = to(302, "https://w.example.workers.dev/");
    expect((await guarded(url, { redirect: "manual" })).status).toBe(302);
    await expect(guarded(url, { redirect: "error" })).rejects.toThrow(TypeError);
    await expect(guarded(`${base}/loop`)).rejects.toThrow(/too many redirects/);
  });
});

describe("the browser-side CSP header", () => {
  beforeEach(() => {
    process.env.H2G_PASSWORD = "test-pw";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ n: 0 }))));
  });

  it("limits scripts and forms to this server while the flag is on", async () => {
    process.env.H2G_DIRECT_GARMIN_LOGIN = "true";
    for (const path of ["/login", "/setup", "/api/settings"]) {
      const res = await proxy(new NextRequest(`http://h${path}`));
      expect(res.headers.get("content-security-policy")).toBe(DIRECT_LOGIN_CSP);
    }
    expect(DIRECT_LOGIN_CSP).toBe("connect-src 'self'; form-action 'self'");
  });

  it("is absent while the flag is off, so the Worker path is unchanged", async () => {
    const res = await proxy(new NextRequest("http://h/login"));
    expect(res.headers.get("content-security-policy")).toBeNull();
  });
});

describe("inventory of Worker addresses (fails on a new one)", () => {
  /**
   * Every *.workers.dev address the app or its Garmin dependencies contain,
   * with where it is and what keeps it from being used on a direct-login
   * server. A new entry means new code can reach a Worker: route it through
   * H2G_DIRECT_GARMIN_LOGIN (or prove the block covers it), then add it here.
   */
  const KNOWN: Record<string, string> = {
    "components/connect-garmin.tsx garmin-auth-sso.gkos.workers.dev":
      "manual-ticket exchange (#679); with directLogin it posts to /api/garmin-ticket-exchange instead",
    "node_modules/garmin-auth/dist/sso-worker.js garmin-auth-sso.gkos.workers.dev":
      "default login Worker; lib/garmin-login-worker.ts never uses it while the flag is on",
    "node_modules/garmin-auth/dist/sso-worker.d.ts garmin-auth-sso.gkos.workers.dev": "type declaration of the same default",
  };
  const WEB = join(__dirname, "..");
  const SCAN = ["app", "components", "lib", "proxy.ts", "instrumentation.ts", "next.config.ts",
    "node_modules/garmin-auth/dist", "node_modules/hevy2garmin/dist"];
  // garmin-auth's compiled Worker (dist/sso-worker-handler.js) is scanned too: it names no Worker.
  const SKIP = /\.test\./;

  function files(p: string): string[] {
    const abs = join(WEB, p);
    if (!statSync(abs, { throwIfNoEntry: false })) return [];
    if (statSync(abs).isFile()) return [abs];
    return readdirSync(abs).flatMap((f) => files(join(p, f)));
  }

  it("matches the reviewed list exactly", () => {
    const found = new Set<string>();
    for (const f of SCAN.flatMap(files)) {
      if (!/\.(ts|tsx|js|mjs|cjs)$/.test(f) || SKIP.test(f)) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/[a-z0-9.-]+\.workers\.dev/gi)) {
        found.add(`${relative(WEB, f)} ${m[0].toLowerCase()}`);
      }
    }
    expect([...found].sort()).toEqual(Object.keys(KNOWN).sort());
  });
});
