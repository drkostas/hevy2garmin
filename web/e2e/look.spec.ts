import { test, expect } from "@playwright/test";
import { faintWords } from "./look";

/** The check that reads the colours has to see a word that is hard to read, and leave the others alone. */
test("finds the words that are hard to read, and only those", async ({ page }) => {
  await page.setContent(`<meta name="viewport" content="width=device-width"><body style="margin:0;background:#fff;font:16px sans-serif">
    <p style="color:#949494">pale on white</p>
    <p style="color:#6f6f6f">grey on white</p>
    <p style="opacity:.4">half gone</p>
    <div style="position:relative;height:60px">
      <svg width="300" height="60" style="position:absolute;inset:0"><rect width="300" height="60" fill="#0b1240"/><text x="10" y="50" fill="#fff">white in a drawing</text></svg>
      <span style="position:absolute;left:10px;top:4px;color:#081038">dark on a dark drawing</span>
    </div>
    <div style="width:200px;height:10px;overflow:hidden"><p style="margin:40px 0 0;color:#eee">cut off</p></div>
    <details><summary>folded</summary><p style="color:#eee">nobody sees this</p></details>
    <details open><summary>unfolded</summary><p style="color:#949494">pale and unfolded</p></details>
    <button style="color:transparent">covers a line</button>
    <p style="color:rgb(0 0 0 / .3)">thin ink</p>
    <p style="margin-top:900px">under the bar</p>
    <div style="position:fixed;bottom:0;left:0;right:0;height:300px;background:#111;color:#fff">the bar</div>
    <button disabled style="color:#ccc;background:#fff">switched off</button>
  </body>`);
  const faint = (await faintWords(page)).map((line) => line.replace(/^.* to 1: /, ""));
  expect(faint.sort()).toEqual(["dark on a dark drawing", "half gone", "pale and unfolded", "pale on white", "thin ink"]);
});
