"use client";

import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { IntentLink } from "@/components/intent-link";
import { withBasePath } from "@/lib/base-path";

/** `also` are the pages without a word of their own in the menu. */
const PAGES: Array<{ href: string; label: string; also?: string[] }> = [
  { href: "/dashboard", label: "Start" },
  { href: "/plan", label: "Plan" },
  { href: "/workouts", label: "Workouts" },
  { href: "/routines", label: "Routines" },
  { href: "/mappings", label: "Exercises" },
  { href: "/settings", label: "Settings", also: ["/setup"] },
];

/** Only the demo site has it, and only with the app's credentials from Hevy (#910). */
const TRY_PAGE = { href: "/try", label: "Try it yourself" };

export function NavBar({ authEnabled = false, tryPage = false }: { authEnabled?: boolean; tryPage?: boolean }) {
  const pages = tryPage ? [...PAGES, TRY_PAGE] : PAGES;
  const pathname = usePathname();
  const router = useRouter();
  const menu = useRef<HTMLDialogElement>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const isActive = (page: (typeof PAGES)[number]) =>
    [page.href, ...(page.also ?? [])].some((href) => pathname === href || pathname.startsWith(href + "/"));

  // Hide the whole bar on the login screen.
  if (pathname === "/login") return null;

  const close = () => menu.current?.close();

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch(withBasePath("/api/logout"), { method: "POST" });
    } catch {
      // ignore — navigate to login regardless
    }
    close();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="edge flex items-center justify-between gap-6 bg-sky pt-[max(26px,env(safe-area-inset-top))] pb-2 text-ink md:pt-9">
      <IntentLink href="/dashboard" className="text-[18px] font-[650] tracking-[-0.01em] md:text-[19px]">
        hevy2garmin
      </IntentLink>

      <nav aria-label="Pages" className={`flex items-center whitespace-nowrap max-md:hidden ${tryPage ? "gap-3 lg:gap-7" : "gap-7"}`}>
        {pages.map((page) => (
          <IntentLink
            key={page.href}
            href={page.href}
            aria-current={isActive(page) ? "page" : undefined}
            className={`py-2 hover:underline hover:underline-offset-4 ${isActive(page) ? "font-[700]" : ""}`}
          >
            {page.label}
          </IntentLink>
        ))}
        {authEnabled && (
          <button type="button" onClick={logout} disabled={loggingOut} className="cursor-pointer py-2 hover:underline hover:underline-offset-4 disabled:opacity-55">
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        )}
      </nav>

      <button type="button" aria-label="Open the menu" onClick={() => menu.current?.showModal()} className="-m-3 cursor-pointer p-3 md:hidden">
        <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
          <path d="M0 6h24M0 14h24" stroke="currentColor" strokeWidth="2.5" />
        </svg>
      </button>

      <dialog ref={menu} aria-label="Menu" className="menu md:hidden">
        <div className="edge flex items-center justify-between pt-[max(26px,env(safe-area-inset-top))]">
          <span className="text-[18px] font-[650] tracking-[-0.01em]">hevy2garmin</span>
          <button type="button" aria-label="Close the menu" onClick={close} className="-m-3 cursor-pointer p-3">
            <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
              <path d="M4 2l16 16M20 2L4 18" stroke="currentColor" strokeWidth="2.5" />
            </svg>
          </button>
        </div>
        <nav aria-label="Pages" className="edge mt-10 flex flex-col">
          {pages.map((page) => (
            <IntentLink
              key={page.href}
              href={page.href}
              onClick={close}
              aria-current={isActive(page) ? "page" : undefined}
              className={`py-3 text-[32px] leading-tight tracking-[-0.03em] ${isActive(page) ? "font-[750]" : "font-[450]"}`}
            >
              {page.label}
            </IntentLink>
          ))}
          {authEnabled && (
            <button type="button" onClick={logout} disabled={loggingOut} className="mt-8 cursor-pointer self-start py-3 underline underline-offset-4 disabled:opacity-55">
              {loggingOut ? "Logging out…" : "Log out"}
            </button>
          )}
        </nav>
      </dialog>
    </header>
  );
}
