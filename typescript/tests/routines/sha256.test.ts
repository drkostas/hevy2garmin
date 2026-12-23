import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/routines/sha256";

/** The engine's SHA-256 against Node's, which the content hash used before it moved here (#829). */
const node = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

describe("sha256Hex", () => {
  it("matches the published test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("matches Node's at every length around a block edge", () => {
    for (let n = 0; n <= 200; n += 1) {
      const s = "a".repeat(n);
      expect(sha256Hex(s), `length ${n}`).toBe(node(s));
    }
  });

  it("matches Node's on long and non-ASCII text", () => {
    const long = JSON.stringify({ steps: Array.from({ length: 500 }, (_, i) => ({ i, name: `step ${i}` })) });
    expect(sha256Hex(long)).toBe(node(long));
    for (const s of ["é", "Übung 💪", "\u0000\u007f\u0080￿"]) expect(sha256Hex(s)).toBe(node(s));
  });
});
