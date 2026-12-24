/** What the specs that look at pages share: the screens, what is too wide for one, and a page's errors. */
import type { Page } from "@playwright/test";

/** The words of what sticks out at the right of the screen. A box that scrolls by itself may hold more. */
export const tooWide = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => {
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(up).overflowX)) return true;
      }
      return false;
    };
    const out = Array.from(document.querySelectorAll("body *"))
      .filter((el) => !(el instanceof SVGElement) && (el.textContent ?? "").trim() && el.children.length === 0)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && (r.right > width + 1 || r.left < -1) && !scrolls(el.parentElement);
      })
      .map((el) => (el.textContent ?? "").trim().slice(0, 40));
    return document.documentElement.scrollWidth > width ? [`the page is ${document.documentElement.scrollWidth} px wide`, ...out] : out;
  });

export const SCREENS = [
  { size: "wide", width: 1440, height: 900 },
  { size: "phone", width: 390, height: 844 },
] as const;

/** The errors a page throws or logs from now on, as a list that fills. */
export function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  page.on("console", (m) => {
    // The specs refuse the calls to /api.
    if (m.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  return errors;
}
