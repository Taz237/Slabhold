import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COPY_READ_COPY, scanReadCopyOf } from "./copy-read";

/** A made-up slab read, as the phone sends it. */
const CAPTURE = {
  lines: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "GEM MT 10", "87654321"],
  backLines: null,
  image: "data:image/jpeg;base64,QUJD",
  backImage: "data:image/jpeg;base64,QUJD",
  kind: "slab" as const,
  boxes: [[0.05, 0.93, 0.1, 0.03]],
  confidences: [1, 1, 1, 1, 0.4, 1, 1],
  sources: ["label"],
  alternates: [["P5A"], [], [], [], ["STAR5"], [], ["87654327"]],
  cert: "87654321",
};

describe("Copy this read: a scan's text, ready to paste as a bake-off case", () => {
  const copied = scanReadCopyOf(CAPTURE, "Puka Nacua · 2023 · Donruss Optic · #238");
  const parsed = JSON.parse(copied);

  it("keeps the lines, each line's place, how sure the phone was, and what the sheet showed", () => {
    assert.equal(parsed.kind, "slab");
    assert.deepEqual(parsed.lines.slice(0, 6), CAPTURE.lines.slice(0, 6));
    assert.deepEqual(parsed.boxes, CAPTURE.boxes);
    assert.deepEqual(parsed.confidences, CAPTURE.confidences);
    assert.deepEqual(parsed.sources, CAPTURE.sources);
    assert.equal(parsed.shown, "Puka Nacua · 2023 · Donruss Optic · #238");
  });

  it("never the photo, and never a real cert: long numbers keep their length with made-up digits", () => {
    assert.doesNotMatch(copied, /base64|image/);
    assert.doesNotMatch(copied, /87654321|87654327/);
    assert.equal(parsed.lines[6], "12345678");
    assert.equal(parsed.cert, "12345678");
    assert.equal(parsed.alternates[6][0], "12345678");
  });

  it("a card with nothing extra is still a whole case", () => {
    const bare = JSON.parse(scanReadCopyOf({ lines: ["AIDAN MILLER"], backLines: ["BP-27"], image: null, kind: "card" }, ""));
    assert.deepEqual(bare, { kind: "card", lines: ["AIDAN MILLER"], backLines: ["BP-27"], shown: "" });
  });

  it("the words on the button are plain", () => {
    assert.deepEqual(COPY_READ_COPY, { copy: "Copy this read", copied: "Copied", failed: "Couldn't copy" });
  });
});
