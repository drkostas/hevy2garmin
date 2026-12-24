import { answer, forget, TRY_COOKIES, tryRoute } from "@/lib/try-out";

export const dynamic = "force-dynamic";

/** POST /api/try/forget clears both sign-ins from the visitor's browser, which is the only place they are. */
export const POST = tryRoute(async () => {
  const res = answer({ ok: true });
  forget(res, ...TRY_COOKIES);
  return res;
});
