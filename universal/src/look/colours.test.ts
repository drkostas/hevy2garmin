import { describe, expect, it } from "vitest";
import { DAY, NIGHT } from "./colours";

/** How well words of one colour can be read on another, from 1 to 21. Normal text needs 4.5. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("the colours", () => {
  it.each([
    ["day", DAY],
    ["night", NIGHT],
  ])("can be read by %s wherever words stand on them", (_, c) => {
    expect(contrast(c.ink, c.sky)).toBeGreaterThan(4.5);
    for (const words of [c.on, c["on-soft"], c.hot, c.alarm]) expect(contrast(words, c.floor)).toBeGreaterThan(4.5);
    // The flag of today and the button to the website turn the two colours round.
    expect(contrast(c.floor, c.on)).toBeGreaterThan(4.5);
  });
});
