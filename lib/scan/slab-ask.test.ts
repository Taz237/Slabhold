import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { compIdentityFromMatch, gradeOpen, scanCompGrade } from "./comp";
import { readyToSave } from "./confirm";
import { awaitsGrade, awaitsVersion, lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, type ScanMatch } from "./match";
import { cardInputFromScan, matchWithChosenGrade } from "./quick-add";
import { scanReadFrom, slabLabelOf, withGradeLine, withVersionLine, type ScanCapture } from "./session";
import { readSlabLabel } from "./slab-label";

/**
 * A graded slab is named from its label, takes only a parallel on its set's own list, and is
 * asked "Which grader?" instead of ever being priced as a raw card. The 2023 Donruss Optic
 * Puka Nacua Stars #238 PSA 10 is the card these were found on. Every line is typed, not
 * captured: a made-up cert, made-up sales, no photo.
 */

const box = (y: number, x = 0.05, width = 0.4) => [x, y, width, 0.03];
const psa = (variety: string) => ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", variety, "GEM MT 10", "87654321"];
const PSA_BOXES = [box(0.93, 0.05, 0.1), box(0.93, 0.2), box(0.93, 0.7, 0.2), box(0.88), box(0.84), box(0.88, 0.7), box(0.84, 0.7)];
const CARD_FRONT = ["RATED ROOKIE", "PUKA NACUA", "RAMS", "WR"];
const CARD_BOXES = [box(0.62), box(0.12), box(0.08), box(0.05, 0.6, 0.1)];

function capture(over: Partial<ScanCapture> & { lines: string[] }): ScanCapture {
  return { backLines: null, image: null, kind: "slab", ...over };
}

/** The phone's side: settled once, then read and matched with the real product lists. */
async function scan(over: Partial<ScanCapture> & { lines: string[] }): Promise<{ settled: ScanCapture; top: ScanMatch }> {
  const settled = settleCapture(capture(over), SCAN_DIRECTORY);
  const top = rankScanMatches(scanReadFrom(settled, SCAN_DIRECTORY), [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists: [] }).matches[0];
  assert.ok(top);
  return { settled, top };
}

function sold(id: string, title: string, price: number, grade: string | null = "10"): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: 0,
    currency: "USD",
    condition: grade ? "Graded" : "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: id,
    item_link: "",
    image_url: null,
    details: { grading: { graded: grade != null, grader: grade ? "PSA" : null, grade, condition: null } },
  };
}

/** Made-up sales: the Stars in PSA 10, beside a raw one, a PSA 9, a base and a Red Stars. */
const SOLDS = [
  sold("stars1", "2023 Donruss Optic Puka Nacua Stars Prizm #238 RC PSA 10", 410),
  sold("stars2", "Puka Nacua 2023 Optic Rated Rookie Stars #238 PSA 10 GEM MINT", 430),
  sold("stars3", "2023 Panini Donruss Optic Puka Nacua RC Stars #238 PSA 10", 420),
  sold("raw", "2023 Donruss Optic Puka Nacua Stars #238 Rated Rookie", 55, null),
  sold("nine", "2023 Donruss Optic Puka Nacua Stars #238 PSA 9", 120, "9"),
  sold("base", "2023 Donruss Optic Puka Nacua #238 Rated Rookie PSA 10", 150),
  sold("red", "2023 Donruss Optic Puka Nacua Red Stars #238 PSA 10", 900),
];

function harness() {
  const queries: string[] = [];
  let cacheReads = 0;
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (key) => loadChecklistsFor(key),
    cachedTitles: async () => [],
    quickCompCache: async () => {
      cacheReads += 1;
      return null;
    },
    liveSearch: async (query) => {
      queries.push(query);
      return { ok: true, results: SOLDS, fetchedAt: "2026-11-16T12:00:00.000Z" };
    },
    storeQuickComp: async () => {},
  };
  return { deps, queries, cacheReads: () => cacheReads };
}

/** The server's side: what the hub posts for a settled capture (never its photo or its boxes). */
const posted = (settled: ScanCapture) => ({
  capture: {
    lines: settled.lines,
    backLines: settled.backLines,
    kind: settled.kind,
    versionLine: settled.versionLine ?? null,
    gradeLine: settled.gradeLine ?? null,
    labelOnly: settled.labelOnly === true,
    labelUnsure: settled.labelUnsure === true,
    labelMargin: settled.labelMargin === true,
  },
  rows: [],
});

describe("a label's variety is the label's own lines", () => {
  it("lines after the label's last line are set aside, never glued onto the variety", () => {
    const read = readSlabLabel([...psa("STARS"), ...CARD_FRONT]);
    assert.equal(read.varietyText, "STARS");
    assert.deepEqual(read.strayLines, ["RATED ROOKIE", "PUKA NACUA", "RAMS", "WR"]);
  });

  it("lines before the label's first line are set aside too (the label pass's lines came last)", () => {
    const read = readSlabLabel(["RATED ROOKIE", "RAMS", ...psa("STARS")]);
    assert.equal(read.varietyText, "STARS");
    assert.deepEqual(read.strayLines, ["RATED ROOKIE", "RAMS"]);
  });

  it("a clean label has no stray lines, and reads as it always did", () => {
    const read = readSlabLabel(psa("STARS"));
    assert.equal(read.varietyText, "STARS");
    assert.equal(read.strayLines, undefined);
    assert.equal(read.varietyUnsure, undefined);
  });

  it("with the label strip alone (labelOnly), every line left over is the label's", () => {
    const read = readSlabLabel(["2023 DONRUSS OPTIC", "PUKA NACUA", "#238", "PSA", "GEM MT 10", "STARS"], { labelOnly: true });
    assert.equal(read.varietyText, "STARS");
    assert.equal(read.strayLines, undefined);
    assert.equal(read.labelOnly, true);
  });

  it("the version the collector picked is the variety, whatever else the lines say", () => {
    const picked = withVersionLine(capture({ lines: [...psa("STARS"), ...CARD_FRONT] }), "Red Stars");
    const read = readSlabLabel(picked.lines, { version: picked.versionLine! });
    assert.equal(read.varietyText, "RED STARS");
    assert.equal(read.versionPicked, true);
  });

  it("a variety line the phone doubted marks the read; doubt on another line doesn't", () => {
    const lines = psa("RED");
    assert.equal(readSlabLabel(lines, { labelOnly: true, unsure: lines.map((line) => line === "RED") }).varietyUnsure, true);
    assert.equal(readSlabLabel(lines, { labelOnly: true, unsure: lines.map((line) => line === "87654321") }).varietyUnsure, undefined);
  });
});

describe("a slab's parallel is one on its set's own list, or it is asked", () => {
  it("STARS on the 2023 Donruss Optic list, on a clean label: Stars, sure", async () => {
    const { top } = await scan({ lines: psa("STARS"), boxes: PSA_BOXES, confidences: Array(7).fill(1), sources: Array(7).fill("label") });
    assert.equal(top.parallel, "Stars");
    assert.equal(top.sureness.parallel, "sure");
  });

  it("RED STARS and PURPLE STARS are their own parallels, never Red, Purple or Stars", async () => {
    assert.equal((await scan({ lines: psa("RED STARS") })).top.parallel, "Red Stars");
    assert.equal((await scan({ lines: psa("PURPLE STARS") })).top.parallel, "Purple Stars");
  });

  it("words the list doesn't have are asked, the label's words among the choices: never named", async () => {
    const { top } = await scan({ lines: psa("ZEBRA STARS") });
    assert.equal(top.parallel, "");
    assert.equal(top.sureness.parallel, "unsure");
    assert.equal(top.parallelOptions[0]?.name, "Zebra Stars");
    assert.ok(top.parallelOptions.some((option) => option.name === "Stars"));
  });

  it("a long line of the card's own words is never offered back as a choice", async () => {
    const { top } = await scan({ lines: psa("RATED ROOKIE RAMS WIDE RECEIVER OPTIC") });
    assert.equal(top.parallel, "");
    assert.ok(!top.parallelOptions.some((option) => /rookie|rams/i.test(option.name)), top.parallelOptions.map((option) => option.name).join(", "));
    assert.ok(top.parallelOptions.length > 0);
  });

  it("a label missing its grade, year, set or player is half a label: its parallel is asked", async () => {
    const noGrade = (await scan({ lines: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "87654321"] })).top;
    assert.equal(noGrade.parallel, "");
    assert.equal(noGrade.parallelOptions[0]?.name, "Stars");
    // Nothing after STARS says the label went on: it could be the card's own word. Asked, Base first.
    const half = (await scan({ lines: ["2023 DONRUSS OPTIC", "PUKA NACUA", "STARS"] })).top;
    assert.equal(half.parallel, "");
    assert.equal(half.parallelOptions[0]?.name, "Base");
  });

  it("the version the collector picked wins, on the phone and on the server's re-read", async () => {
    const first = await scan({ lines: [...psa("STARS"), ...CARD_FRONT] });
    assert.equal(first.top.parallel, "");
    const picked = withVersionLine(first.settled, "Red Stars");
    const again = await scan(picked);
    assert.equal(again.top.parallel, "Red Stars");
    assert.equal(again.top.sureness.parallel, "sure");
    const { deps } = harness();
    const result = await lookupLiveSolds(posted(again.settled), "fixture-user", deps);
    assert.equal(result.matches[0]?.parallel, "Red Stars");
  });
});

describe("a slab whose grader or grade didn't read is asked, never priced or saved as raw", () => {
  const slab = (company: string, number: string, authentic = false): Pick<ScanMatch, "grade"> => ({ grade: { company, number, qualifier: "", certNumber: "", authentic, autoGrade: "" } });

  it("gradeOpen: no grader, or a grader with no number. A raw card, a whole grade and Authentic are not open", () => {
    assert.equal(gradeOpen(slab("", "10")), true);
    assert.equal(gradeOpen(slab("", "")), true);
    assert.equal(gradeOpen(slab("PSA", "")), true);
    assert.equal(gradeOpen(slab("PSA", "10")), false);
    assert.equal(gradeOpen(slab("PSA", "", true)), false);
    assert.equal(gradeOpen({ grade: null }), false);
  });

  it("scanCompGrade: null while it is open (nothing to price it as), never Raw", () => {
    assert.equal(scanCompGrade(slab("", "10")), null);
    assert.equal(scanCompGrade(slab("PSA", "")), null);
    assert.equal(scanCompGrade(slab("PSA", "10")), "PSA 10");
    assert.equal(scanCompGrade({ grade: null }), "Raw");
  });

  it("no price identity, no one-tap save, and the Grade chip never turns it raw on its own", async () => {
    const { top } = await scan({ lines: psa("STARS").slice(1) });
    assert.equal(top.grade?.company, "");
    assert.equal(top.grade?.number, "10");
    assert.equal(awaitsGrade(top), true);
    assert.equal(compIdentityFromMatch(top, scanCompGrade(top)), null);
    assert.equal(readyToSave(top), false);
    assert.equal(cardInputFromScan(top, { photo: null, accent: "#7C3AED", isPublic: false }), null);
    assert.equal(matchWithChosenGrade(top, null), top);
    // The collector's own "Not graded" is theirs to say.
    assert.equal(matchWithChosenGrade(top, "Raw").grade, null);
  });

  it("the server asks first: no cache read, no search, no price", async () => {
    const { settled } = await scan({ lines: psa("STARS").slice(1) });
    const { deps, queries, cacheReads } = harness();
    const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
    assert.deepEqual(result.comp, { status: "grade" });
    assert.equal(result.query, null);
    assert.equal(queries.length, 0);
    assert.equal(cacheReads(), 0);
    assert.equal(result.matches[0]?.playerName, "Puka Nacua");
  });

  it("PSA picked: the same scan read with the grader, and only the 3 Stars PSA 10 sales. No raw, PSA 9, base or Red Stars", async () => {
    const { settled } = await scan({ lines: psa("STARS").slice(1), labelOnly: true, labelMargin: true });
    const picked = withGradeLine(settled, "PSA");
    assert.equal(picked.lines[0], "PSA");
    const again = await scan(picked);
    assert.equal(scanCompGrade(again.top), "PSA 10");
    assert.equal(again.top.parallel, "Stars");
    const { deps, queries } = harness();
    const result = await lookupLiveSolds(posted(again.settled), "fixture-user", deps);
    assert.ok(queries.length >= 1);
    assert.match(queries[0], /PSA 10/);
    assert.ok(result.comp.status === "ok");
    // Pricing fix 11: "Puka Nacua 2023 Optic …" leaves out only "Donruss" and prints #238, so the $430 sale counts again.
    assert.deepEqual(result.comp.sales.map((sale) => sale.priceCents).sort((a, b) => a - b), [41000, 42000, 43000]);
  });

  it("a second pick replaces the first, and an empty pick takes the line back off", () => {
    const base = capture({ lines: psa("STARS").slice(1) });
    const bgs = withGradeLine(withGradeLine(base, "PSA"), "BGS");
    assert.deepEqual(bgs.lines, ["BGS", ...base.lines]);
    assert.deepEqual(withGradeLine(bgs, " ").lines, base.lines);
    assert.equal(withGradeLine(bgs, " ").gradeLine, null);
  });

  it("the label cut off under the grader: 'Which grade?', and the grade picked is read as the label's", async () => {
    const cut = await scan({ lines: ["PSA", "2023 DONRUSS OPTIC", "PUKA NACUA", "STARS", "87654321"] });
    assert.equal(cut.top.grade?.company, "PSA");
    assert.equal(gradeOpen(cut.top), true);
    const again = await scan(withGradeLine(cut.settled, "PSA 9"));
    assert.equal(scanCompGrade(again.top), "PSA 9");
    // The collector's grade says nothing of how well the label read: half a label keeps its parallel asked.
    assert.equal(again.top.parallel, "");
    assert.equal(slabLabelOf(again.settled, SCAN_DIRECTORY).varietyUnsure, true);
  });

  it("'Other' is a grader too: never raw", async () => {
    const { settled } = await scan({ lines: psa("STARS").slice(1) });
    const again = await scan(withGradeLine(settled, "Other"));
    assert.equal(again.top.grade?.company, "Other");
    assert.equal(gradeOpen(again.top), false);
    assert.notEqual(scanCompGrade(again.top), "Raw");
  });
});

describe("\"Which version?\" only when the label doesn't say", () => {
  const places = { boxes: PSA_BOXES, confidences: Array(7).fill(1), sources: Array(7).fill("label") };

  it("RED read sure, and Red Stars is on the list too: asked, Red first then the longer ones. Never named Red, never priced", async () => {
    const { top } = await scan({ lines: psa("RED"), ...places });
    assert.equal(top.parallel, "");
    assert.equal(top.sureness.parallel, "unsure");
    assert.deepEqual(top.parallelOptions.slice(0, 2).map((option) => option.name), ["Red", "Red Stars"]);
    assert.equal(awaitsVersion(top), true);
    assert.equal(readyToSave(top), false);
  });

  it("RED STARS read whole is named: nothing on the list is longer", async () => {
    const { top } = await scan({ lines: psa("RED STARS"), ...places });
    assert.equal(top.parallel, "Red Stars");
    assert.equal(top.sureness.parallel, "sure");
  });

  it("STARS at the label's left edge is named; starting in from it, or with no places sent, it is asked", async () => {
    assert.equal((await scan({ lines: psa("STARS"), ...places })).top.parallel, "Stars");
    const indented = await scan({ lines: psa("STARS"), ...places, boxes: [...PSA_BOXES.slice(0, 4), box(0.84, 0.15, 0.3), ...PSA_BOXES.slice(5)] });
    assert.equal(indented.top.parallel, "");
    assert.deepEqual(indented.top.parallelOptions.map((option) => option.name), ["Stars", "Red Stars", "Purple Stars"]);
    assert.equal((await scan({ lines: psa("STARS") })).top.parallel, "");
  });

  it("the collector's pick is final: Red picked is Red", async () => {
    const { settled } = await scan({ lines: psa("RED"), ...places });
    const again = await scan(withVersionLine(settled, "Red"));
    assert.equal(again.top.parallel, "Red");
    assert.equal(again.top.sureness.parallel, "sure");
  });

  it("STAR5 offers Stars first and never the misread", async () => {
    const { top } = await scan({ lines: psa("STAR5"), ...places });
    assert.equal(top.parallel, "");
    assert.equal(top.parallelOptions[0]?.name, "Stars");
    assert.ok(!top.parallelOptions.some((option) => /star5/i.test(option.name)));
  });

  it("a number alone on the label is kept aside, never glued onto the variety", () => {
    const label = readSlabLabel(["PSA", "2023 DONRUSS OPTIC", "238", "PUKA NACUA", "STARS", "GEM MT 10", "87654321"], { labelOnly: true });
    assert.equal(label.cardNumber, "");
    assert.equal(label.bareNumber, "238");
    assert.equal(label.varietyText, "STARS");
  });
});

describe("the four ways the Nacua Stars PSA 10 went wrong now end right, or ask", () => {
  it("1. the card's own words read with the label: with each line's place, it is Stars PSA 10 and priced from its own sales", async () => {
    const { settled, top } = await scan({ lines: [...psa("STARS"), ...CARD_FRONT], boxes: [...PSA_BOXES, ...CARD_BOXES], confidences: Array(11).fill(1), sources: Array(11).fill("card") });
    assert.deepEqual(settled.lines, psa("STARS"));
    assert.equal(top.parallel, "Stars");
    assert.equal(top.sureness.parallel, "sure");
    assert.equal(scanCompGrade(top), "PSA 10");
    const { deps, queries } = harness();
    const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
    assert.equal(queries[0], "2023 Donruss Optic Puka Nacua 238 Stars PSA 10");
    assert.ok(!queries.some((query) => /rookie|rams/i.test(query)), queries.join(" | "));
    assert.ok(result.comp.status === "ok");
    // Pricing fix 11: the "2023 Optic" title (no "Donruss") prints #238, so it counts again.
    assert.equal(result.comp.nSales, 3);
  });

  it("1b. the same on an older build (lines only): 'Which version?' with Stars first, nothing searched or priced", async () => {
    const { settled, top } = await scan({ lines: [...psa("STARS"), ...CARD_FRONT] });
    assert.equal(top.parallel, "");
    assert.deepEqual(top.parallelOptions.map((option) => option.name), ["Stars", "Red Stars", "Purple Stars"]);
    const { deps, queries, cacheReads } = harness();
    const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
    assert.deepEqual(result.comp, { status: "version" });
    assert.equal(queries.length + cacheReads(), 0);
  });

  it("2. the PSA logo didn't read: 'Which grader?', never a raw price", async () => {
    const { settled, top } = await scan({ lines: psa("STARS").slice(1) });
    assert.equal(gradeOpen(top), true);
    const { deps, queries } = harness();
    const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
    assert.deepEqual(result.comp, { status: "grade" });
    assert.equal(queries.length, 0);
  });

  it("3. the phone called it a card: it is still a slab (its label says so), and its grade is never dropped", async () => {
    const whole = await scan({ kind: "card", lines: [...psa("STARS"), ...CARD_FRONT] });
    assert.equal(whole.settled.kind, "slab");
    assert.equal(scanCompGrade(whole.top), "PSA 10");
    const noLogo = await scan({ kind: "card", lines: [...psa("STARS").slice(1), ...CARD_FRONT] });
    assert.equal(noLogo.settled.kind, "slab");
    assert.ok(noLogo.top.grade);
    assert.equal(gradeOpen(noLogo.top), true);
    const barcode = await scan({ kind: "card", lines: ["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS"], cert: "87654321" });
    assert.equal(barcode.settled.kind, "slab");
    assert.equal(gradeOpen(barcode.top), true);
  });

  it("4. half the variety read (RED of RED STARS, the phone unsure): 'Which version?' with Red Stars offered, never Red on a guess", async () => {
    for (const doubt of [{ confidences: [1, 1, 1, 1, 0.3, 1, 1] }, { confidences: Array(7).fill(1), alternates: [[], [], [], [], ["RED STARS"], [], []] }]) {
      const { settled, top } = await scan({ lines: psa("RED"), boxes: PSA_BOXES, sources: Array(7).fill("label"), ...doubt });
      assert.equal(settled.labelUnsure, true);
      assert.equal(top.parallel, "");
      assert.equal(top.sureness.parallel, "unsure");
      assert.ok(top.parallelOptions.some((option) => option.name === "Red Stars"));
      const { deps, queries } = harness();
      const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
      assert.notEqual(result.matches[0]?.parallel, "Red");
      assert.equal(queries.length, 0);
    }
  });
});

describe("an Authentic slab (no grade number) is never priced as a raw card", () => {
  // Read as a current build sends it: the label strip alone, its variety line at the label's left edge.
  const AUTHENTIC = ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "AUTHENTIC", "STARS", "AUTO 10", "87654321"];

  it("its grade reads PSA Authentic, not open and not Raw, and it still saves in one tap as Authentic", async () => {
    const { top } = await scan({ lines: AUTHENTIC, labelOnly: true, labelMargin: true });
    assert.equal(top.grade?.authentic, true);
    assert.equal(gradeOpen(top), false);
    assert.equal(scanCompGrade(top), "PSA Authentic");
    // Keeping the chip the scan read keeps the slab's own grade (its cert, its autograph grade).
    assert.equal(matchWithChosenGrade(top, "PSA Authentic"), top);
    assert.equal(cardInputFromScan(top, { photo: null, accent: "#7C3AED", isPublic: false })?.grade, "PSA Authentic");
  });

  it("the server shows no sales for it: no cache read, no search, never the raw or PSA 10 prices", async () => {
    const { settled } = await scan({ lines: AUTHENTIC, labelOnly: true, labelMargin: true });
    const { deps, queries, cacheReads } = harness();
    const result = await lookupLiveSolds(posted(settled), "fixture-user", deps);
    assert.deepEqual(result.comp, { status: "none" });
    assert.equal(queries.length, 0);
    assert.equal(cacheReads(), 0);
    assert.equal(result.matches[0]?.playerName, "Puka Nacua");
  });
});
