import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { LABEL_STRIP, withLabelStrip } from "./label-strip";
import { slabLabelOf, type ScanCapture } from "./session";

/**
 * A slab is read from its label strip alone. Every line here is typed, not captured: a made-up
 * cert, and the words a card inside a case prints (the name again, the team, RATED ROOKIE).
 * Boxes are [x, y, width, height], 0...1, origin bottom left: the label is at the top, y near 1.
 */

const box = (y: number, x = 0.05, width = 0.4) => [x, y, width, 0.03];
const LABEL = ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "GEM MT 10", "87654321"];
const LABEL_BOXES = [box(0.93, 0.05, 0.1), box(0.93, 0.2), box(0.93, 0.7, 0.2), box(0.88), box(0.84), box(0.88, 0.7), box(0.84, 0.7)];
const CARD = ["RATED ROOKIE", "PUKA NACUA", "RAMS", "WR"];
const CARD_BOXES = [box(0.6), box(0.12), box(0.08), box(0.05)];

function capture(over: Partial<ScanCapture> & { lines: string[] }): ScanCapture {
  return { backLines: null, image: null, kind: "slab", ...over };
}

const whole = (over: Partial<ScanCapture> = {}) =>
  capture({ lines: [...LABEL, ...CARD], boxes: [...LABEL_BOXES, ...CARD_BOXES], confidences: Array(11).fill(1), sources: Array(11).fill("card"), ...over });

describe("a slab's lines are narrowed to its label strip", () => {
  it("keeps the strip's lines and drops the words of the card inside the case", () => {
    const settled = withLabelStrip(whole(), SCAN_DIRECTORY);
    assert.deepEqual(settled.lines, LABEL);
    assert.equal(settled.labelOnly, true);
    assert.equal(settled.labelUnsure, undefined);
    assert.equal(slabLabelOf(settled, SCAN_DIRECTORY).varietyText, "STARS");
  });

  it("the phone-only details never travel on: no boxes, confidences or sources after settling", () => {
    const settled = settleCapture(whole(), SCAN_DIRECTORY);
    assert.ok(!("boxes" in settled) && !("confidences" in settled) && !("sources" in settled));
    // A raw card's too.
    const raw = settleCapture(capture({ kind: "card", lines: CARD, boxes: CARD_BOXES, confidences: [1, 1, 1, 1], sources: ["card", "card", "card", "card"] }), SCAN_DIRECTORY);
    assert.ok(!("boxes" in raw) && !("labelOnly" in raw));
    assert.deepEqual(raw.lines, CARD);
    assert.equal(raw.kind, "card");
  });

  it("goes by where a line sat, not the order it came in: the label pass's lines can come last", () => {
    const settled = withLabelStrip(
      capture({ lines: [...CARD, ...LABEL], boxes: [...CARD_BOXES, ...LABEL_BOXES], confidences: Array(11).fill(1), sources: [...Array(4).fill("card"), ...Array(7).fill("label")] }),
      SCAN_DIRECTORY,
    );
    assert.deepEqual(settled.lines, LABEL);
  });

  it("a line the label pass read is the label's, even a little under the strip", () => {
    const boxes = [...LABEL_BOXES.slice(0, 4), box(1 - LABEL_STRIP - 0.08), ...LABEL_BOXES.slice(5), ...CARD_BOXES];
    const sources = [...Array(4).fill("card"), "label", ...Array(6).fill("card")];
    assert.deepEqual(withLabelStrip(whole({ boxes, sources }), SCAN_DIRECTORY).lines, LABEL);
  });

  it("a slab shot upside down: the label is the bottom strip", () => {
    const flip = (list: number[][]) => list.map(([x, y, width, height]) => [x, 1 - y - height, width, height]);
    const settled = withLabelStrip(whole({ boxes: flip([...LABEL_BOXES, ...CARD_BOXES]) }), SCAN_DIRECTORY);
    assert.deepEqual(settled.lines, LABEL);
  });

  it("the alternates stay with their lines", () => {
    const alternates = [...LABEL.map((_, index) => (index === 4 ? ["STAR5"] : [])), ...CARD.map(() => ["x"])];
    const settled = withLabelStrip(whole({ alternates }), SCAN_DIRECTORY);
    assert.deepEqual(settled.alternates, LABEL.map((_, index) => (index === 4 ? ["STAR5"] : [])));
  });

  it("no label where one should be (it didn't read): the lines stay as they are, and nothing is called label-only", () => {
    const settled = withLabelStrip(capture({ lines: CARD, boxes: CARD_BOXES, confidences: [1, 1, 1, 1], sources: ["card", "card", "card", "card"] }), SCAN_DIRECTORY);
    assert.deepEqual(settled.lines, CARD);
    assert.equal(settled.labelOnly, undefined);
  });

  it("an older app build (no boxes): the same lines, nothing narrowed", () => {
    const settled = withLabelStrip(capture({ lines: [...LABEL, ...CARD] }), SCAN_DIRECTORY);
    assert.deepEqual(settled.lines, [...LABEL, ...CARD]);
    assert.equal(settled.labelOnly, undefined);
  });

  it("the collector's own lines are never narrowed away: a picked version or grader", () => {
    const first = withLabelStrip(whole(), SCAN_DIRECTORY);
    const again = withLabelStrip({ ...first, lines: [...first.lines, "RED STARS"], versionLine: "RED STARS" }, SCAN_DIRECTORY);
    assert.deepEqual(again.lines, [...LABEL, "RED STARS"]);
  });
});

describe("a label line the phone doubted", () => {
  it("Vision unsure of the variety line: the read is marked, so the parallel is asked", () => {
    const confidences = [...Array(4).fill(1), 0.3, ...Array(6).fill(1)];
    const settled = withLabelStrip(whole({ lines: [...LABEL.slice(0, 4), "RED", ...LABEL.slice(5), ...CARD], confidences }), SCAN_DIRECTORY);
    assert.equal(settled.labelUnsure, true);
    assert.equal(slabLabelOf(settled, SCAN_DIRECTORY).varietyUnsure, true);
  });

  it("another reading of the line has its words and more (RED STARS beside RED): part of it may be missing", () => {
    const alternates = [...Array(4).fill([]), ["RED STARS"], ...Array(6).fill([])];
    const settled = withLabelStrip(whole({ lines: [...LABEL.slice(0, 4), "RED", ...LABEL.slice(5), ...CARD], alternates }), SCAN_DIRECTORY);
    assert.equal(settled.labelUnsure, true);
  });

  it("doubt on a line that isn't the variety (the cert) marks nothing", () => {
    const confidences = [...Array(6).fill(1), 0.2, ...Array(4).fill(1)];
    assert.equal(withLabelStrip(whole({ confidences }), SCAN_DIRECTORY).labelUnsure, undefined);
  });
});

describe("where the variety line starts: a word hidden before it shows", () => {
  it("at the label's left edge with its other lines: marked, so STARS is not a cut-off RED STARS", () => {
    const settled = withLabelStrip(whole(), SCAN_DIRECTORY);
    assert.equal(settled.labelMargin, true);
    assert.equal(slabLabelOf(settled, SCAN_DIRECTORY).varietyAtMargin, true);
  });

  it("starting in from the edge: not marked", () => {
    const boxes = [...LABEL_BOXES.slice(0, 4), box(0.84, 0.15, 0.3), ...LABEL_BOXES.slice(5), ...CARD_BOXES];
    const settled = withLabelStrip(whole({ boxes }), SCAN_DIRECTORY);
    assert.equal(settled.labelOnly, true);
    assert.equal(settled.labelMargin, undefined);
    assert.equal(slabLabelOf(settled, SCAN_DIRECTORY).varietyAtMargin, undefined);
  });

  it("an older build sends no places: never marked", () => {
    const settled = withLabelStrip(capture({ lines: [...LABEL, ...CARD] }), SCAN_DIRECTORY);
    assert.equal(settled.labelMargin, undefined);
  });

  it("a base label has no variety line to place", () => {
    const lines = LABEL.filter((line) => line !== "STARS");
    const boxes = LABEL_BOXES.filter((_, index) => index !== 4);
    assert.equal(withLabelStrip(capture({ lines, boxes, confidences: Array(6).fill(1), sources: Array(6).fill("label") }), SCAN_DIRECTORY).labelMargin, undefined);
  });
});

describe("a slab the shape called a card", () => {
  const card = (over: Partial<ScanCapture> & { lines: string[] }) => withLabelStrip(capture({ kind: "card", ...over }), SCAN_DIRECTORY);

  it("its barcode's cert says slab", () => {
    assert.equal(card({ lines: ["2023 DONRUSS OPTIC", "PUKA NACUA", "STARS"], cert: "87654321" }).kind, "slab");
  });

  it("a big-four grader with a grade or a cert says slab", () => {
    assert.equal(card({ lines: LABEL }).kind, "slab");
    assert.equal(card({ lines: ["SGC", "2023 DONRUSS OPTIC", "PUKA NACUA", "#238", "10 GM"] }).kind, "slab");
  });

  it("the logo didn't read: the label's year line and its grade words still say slab", () => {
    assert.equal(card({ lines: [...LABEL.slice(1), ...CARD] }).kind, "slab");
    assert.equal(card({ lines: ["2020 PANINI PRIZM", "#325", "JUSTIN HERBERT", "NM-MT 8"] }).kind, "slab");
  });

  it("a raw card stays a raw card: a name, a team, RATED ROOKIE, even the word MINT", () => {
    assert.equal(card({ lines: CARD }).kind, "card");
    assert.equal(card({ lines: ["PUKA NACUA", "MINT 9", "RAMS"] }).kind, "card");
    assert.equal(card({ lines: ["2023 DONRUSS OPTIC", "PUKA NACUA", "RAMS"] }).kind, "card");
    assert.equal(card({ lines: ["PSA", "PUKA NACUA", "RAMS"] }).kind, "card");
  });
});

describe("a real PSA label's two-row grade makes the read a slab, whatever the shape said", () => {
  // "GEM MT" on one row, "10" on the row under it: never "GEM MT 10" on one line.
  const ROWS = ["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "GEM MT", "STARS", "10", "87654321"];
  const settle = (lines: string[]) => withLabelStrip(capture({ kind: "card", lines }), SCAN_DIRECTORY);

  it("no logo, no barcode, the shape said card: a slab, its grader left open", () => {
    const settled = settle([...ROWS, ...CARD]);
    assert.equal(settled.kind, "slab");
    const label = slabLabelOf(settled, SCAN_DIRECTORY);
    assert.equal(label.grader, "");
    assert.equal(label.gradeNumber, "10");
    assert.equal(label.varietyText, "STARS");
  });

  it("the rows read across: the grade words end the player's line and the number ends the variety's", () => {
    assert.equal(settle(["2023 DONRUSS OPTIC #238", "PUKA NACUA GEM MT", "STARS 10", "87654321"]).kind, "slab");
  });

  it("the grade words with the cert and no number, or the number and no cert", () => {
    assert.equal(settle(["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "GEM MT", "STARS", "87654321"]).kind, "slab");
    assert.equal(settle(ROWS.slice(0, 6)).kind, "slab");
    assert.equal(settle(["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "NM-MT", "STARS", "8", "87654321"]).kind, "slab");
  });

  it("MINT needs its number and a cert: a card can print the word", () => {
    assert.equal(settle(["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "MINT", "STARS", "9", "87654321"]).kind, "slab");
    assert.equal(settle(["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "MINT", "9"]).kind, "card");
    assert.equal(settle(["2023 DONRUSS OPTIC", "PUKA NACUA", "MINT", "87654321"]).kind, "card");
  });

  it("a raw card stays raw: grade words with no year line, a year line with no grade words, a short grade word", () => {
    assert.equal(settle(["PUKA NACUA", "GEM MT", "10", "RAMS"]).kind, "card");
    assert.equal(settle(["2023 DONRUSS OPTIC", "PUKA NACUA", "10", "87654321", "RAMS"]).kind, "card");
    assert.equal(settle(["2023 DONRUSS OPTIC", "PUKA NACUA", "GM", "10", "RAMS"]).kind, "card");
    assert.equal(settle(["2023 DONRUSS OPTIC", "PUKA NACUA", "GEM MT", "RAMS"]).kind, "card");
  });
});
