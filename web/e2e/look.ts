/** What the specs that look at pages share: the screens, what is too wide for one, what is hard to read, and a page's errors. */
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

interface Word {
  text: string;
  /** Red, green, blue from 0 to 255, and how opaque the word is with everything around it, from 0 to 1. */
  ink: [number, number, number, number];
  /** Where it stands on the whole page: left, top, width, height. */
  box: [number, number, number, number];
}

/** Every word that a person can see, with its colour. Behind an open box the page is dimmed, so only the box counts. */
const words = (page: Page): Promise<Word[]> =>
  page.evaluate(() => {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string): [number, number, number, number] => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const found: Array<{ text: string; ink: [number, number, number, number]; box: [number, number, number, number] }> = [];
    const walk = document.createTreeWalker(document.querySelector("dialog[open]") ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const el = node.parentElement;
      if (!text || !el || el.closest("script, style, noscript, option, title, :disabled, [aria-disabled=true]")) continue;
      const style = getComputedStyle(el);
      // Text in a folded section has a place on the page too, but nobody sees it.
      if (style.visibility !== "visible" || !el.checkVisibility()) continue;
      const ink = rgba(el instanceof SVGElement ? style.fill : style.color);
      // What a box around it cuts off is not seen, and a see-through box makes its words see-through too.
      let [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity];
      for (let up: Element | null = el; up && up !== document.documentElement; up = up.parentElement) {
        const s = getComputedStyle(up);
        ink[3] *= Number(s.opacity);
        if (up !== document.body && (s.overflowX !== "visible" || s.overflowY !== "visible")) {
          const r = up.getBoundingClientRect();
          [left, top, right, bottom] = [Math.max(left, r.left), Math.max(top, r.top), Math.min(right, r.right), Math.min(bottom, r.bottom)];
        }
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of Array.from(range.getClientRects())) {
        const [x, y] = [Math.max(r.left, left, 0), Math.max(r.top, top)];
        const [w, h] = [Math.min(r.right, right) - x, Math.min(r.bottom, bottom) - y];
        // A word without any colour is not there to be read, such as the name of a button that covers a whole line.
        if (ink[3] > 0 && w > 2 && h > 4) found.push({ text: text.replace(/\s+/g, " ").slice(0, 40), ink, box: [x + scrollX, y + scrollY, w, h] });
      }
    }
    return found;
  });

/**
 * The words that are hard to read: less than 4.5 to 1 between a word and what is behind it.
 *
 * The drawings stand behind some words, so the colour behind them is read from a picture of the page
 * without its words, and not from the style of a box. A word that touches the wrong ground with a
 * tenth of its area is already hard to read.
 */
export async function faintWords(page: Page): Promise<string[]> {
  // A bar that stays at the edge of the screen covers words only until somebody scrolls. In its own place it covers none.
  const loose = await page.addStyleTag({ content: "[data-loose] { position: relative !important; inset: auto !important }" });
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll("body *:not(dialog)"))) {
      if (["fixed", "sticky"].includes(getComputedStyle(el).position)) el.setAttribute("data-loose", "");
    }
  });
  const seen = await words(page);
  const without = await page.addStyleTag({
    content: `*, *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important }
      svg text, svg tspan { fill: transparent !important; stroke: transparent !important }`,
  });
  const picture = await page.screenshot({ fullPage: true, scale: "css", caret: "hide" });
  for (const style of [without, loose]) await style.evaluate((el) => (el as Element).remove());
  // A page of its own reads the picture, so no rule of the app about pictures can get in its way.
  const reader = await page.context().newPage();
  try {
    return await reader.evaluate(
      async ({ seen, picture, least }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${picture}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [image.width, image.height];
        const pen = canvas.getContext("2d", { willReadFrequently: true })!;
        pen.drawImage(image, 0, 0);
        const light = (c: number[]) =>
          c.reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
        const faint = new Map<string, number>();
        for (const { text, ink, box } of seen) {
          const [x, y] = [Math.floor(box[0]), Math.floor(box[1])];
          const [w, h] = [Math.min(Math.ceil(box[2]), canvas.width - x), Math.min(Math.ceil(box[3]), canvas.height - y)];
          if (w < 1 || h < 1) continue;
          const pixels = pen.getImageData(x, y, w, h).data;
          const all: number[] = [];
          for (let i = 0; i < pixels.length; i += 4 * 3) {
            const ground = [pixels[i], pixels[i + 1], pixels[i + 2]];
            const word = ground.map((g, k) => ink[k] * ink[3] + g * (1 - ink[3]));
            const [low, high] = [light(word), light(ground)].sort((a, b) => a - b);
            all.push((high + 0.05) / (low + 0.05));
          }
          const worst = all.sort((a, b) => a - b)[Math.floor(all.length / 10)];
          if (worst < least) faint.set(text, Math.min(worst, faint.get(text) ?? worst));
        }
        return Array.from(faint, ([text, ratio]) => `${ratio.toFixed(1)} to 1: ${text}`);
      },
      { seen, picture: picture.toString("base64"), least: 4.5 },
    );
  } finally {
    await reader.close();
  }
}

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
