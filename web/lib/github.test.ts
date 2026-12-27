import { afterEach, describe, expect, it, vi } from "vitest";
import { getGithubRepo, stopSyncWorkflow, syncWorkflowState } from "./github";

const REPO = "someone/hevy2garmin";
const answers = (...list: Array<[number, unknown?]>) => {
  const asked: Array<{ url: string; method: string; token: string | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      asked.push({ url, method: init.method ?? "GET", token: new Headers(init.headers).get("authorization") });
      const [status, body] = list[Math.min(asked.length, list.length) - 1];
      return new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status });
    }),
  );
  return asked;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("getGithubRepo", () => {
  it("takes the setting first, then what Vercel says about the deployment", () => {
    vi.stubEnv("GITHUB_REPO", "");
    vi.stubEnv("VERCEL_GIT_REPO_OWNER", "someone");
    vi.stubEnv("VERCEL_GIT_REPO_SLUG", "my-copy");
    expect(getGithubRepo()).toBe("someone/my-copy");
    vi.stubEnv("GITHUB_REPO", REPO);
    expect(getGithubRepo()).toBe(REPO);
  });
});

describe("syncWorkflowState", () => {
  it("reads whether the workflow runs", async () => {
    const asked = answers([200, { state: "active" }]);
    expect(await syncWorkflowState(REPO, "token-1")).toBe("active");
    expect(asked).toEqual([{ url: `https://api.github.com/repos/${REPO}/actions/workflows/sync.yml`, method: "GET", token: "Bearer token-1" }]);
  });

  it("counts every switched-off state as off", async () => {
    for (const state of ["disabled_inactivity", "disabled_manually", "disabled_fork"]) {
      answers([200, { state }]);
      expect(await syncWorkflowState(REPO, null)).toBe("off");
    }
  });

  it("says when there is no such workflow, and when GitHub gives no answer to use", async () => {
    answers([404]);
    expect(await syncWorkflowState(REPO, null)).toBe("absent");
    answers([403]);
    expect(await syncWorkflowState(REPO, null)).toBe("unknown");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await syncWorkflowState(REPO, null)).toBe("unknown");
  });

  it("asks again without a token that GitHub no longer accepts", async () => {
    const asked = answers([401], [200, { state: "active" }]);
    expect(await syncWorkflowState(REPO, "expired")).toBe("active");
    expect(asked.map((a) => a.token)).toEqual(["Bearer expired", null]);
  });
});

describe("stopSyncWorkflow", () => {
  it("presses GitHub's own switch and leaves the file", async () => {
    const asked = answers([204]);
    expect(await stopSyncWorkflow(REPO, "token-1")).toEqual({ ok: true });
    expect(asked).toEqual([{ url: `https://api.github.com/repos/${REPO}/actions/workflows/sync.yml/disable`, method: "PUT", token: "Bearer token-1" }]);
  });

  it("asks nothing without a token", async () => {
    const asked = answers([204]);
    expect(await stopSyncWorkflow(REPO, null)).toEqual({ ok: false, why: "no GitHub token is saved here" });
    expect(asked).toEqual([]);
  });

  it("says why it was refused, without the token", async () => {
    for (const [status, why] of [[401, "does not accept"], [403, "may not change"], [500, "500"]] as const) {
      answers([status]);
      const said = await stopSyncWorkflow(REPO, "token-1");
      expect(said).toMatchObject({ ok: false });
      expect(JSON.stringify(said)).toContain(why);
      expect(JSON.stringify(said)).not.toContain("token-1");
    }
  });
});
