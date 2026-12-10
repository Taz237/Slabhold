import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { aiCheckRequestFor, settleFromAnswer } from "./ai-check";
import { settleCapture } from "./alternates";
import { BAKEOFF_CASES, type BakeoffCase } from "./bakeoff-fixtures";
import { BACK_BAKEOFF_CASES } from "./bakeoff-fixtures-back";
import { ERA_BAKEOFF_CASES } from "./bakeoff-fixtures-era";
import { LOOKUP_BAKEOFF_CASES } from "./bakeoff-fixtures-lookup";
import { PANINI_BAKEOFF_CASES } from "./bakeoff-fixtures-panini";
import { PLAYER_LIST_BAKEOFF_CASES } from "./bakeoff-fixtures-players";
import { SLAB_LABEL_BAKEOFF_CASES } from "./bakeoff-fixtures-slab-label";
import { TOPPS_MARK_BAKEOFF_CASES } from "./bakeoff-fixtures-topps-mark";
import { WIDE_BAKEOFF_CASES } from "./bakeoff-fixtures-wide";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * The photo check over every bake-off scan, with a made-up model (nothing is called). The scanner
 * itself is untouched, so the bake-off's own six-field score can't move. What this pins down is
 * the check's own promise on real reads: it only ever fills a version that was open, on a raw card,
 * from that card's own list, and a model that tells the truth is never turned into a wrong answer.
 */

const ALL_CASES: BakeoffCase[] = [
  ...BAKEOFF_CASES,
  ...WIDE_BAKEOFF_CASES,
  ...PLAYER_LIST_BAKEOFF_CASES,
  ...LOOKUP_BAKEOFF_CASES,
  ...ERA_BAKEOFF_CASES,
  ...BACK_BAKEOFF_CASES,
  ...PANINI_BAKEOFF_CASES,
  ...TOPPS_MARK_BAKEOFF_CASES,
  ...SLAB_LABEL_BAKEOFF_CASES,
];

const PHOTO = "data:image/jpeg;base64,QUJD";

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/^panini\s+/, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== "paper")
    .sort()
    .join(" ");

function captureOf(scan: BakeoffCase): ScanCapture {
  return settleCapture(
    {
      lines: scan.front,
      backLines: scan.back,
      image: PHOTO,
      kind: scan.kind === undefined ? "card" : scan.kind,
      alternates: scan.alternates ?? null,
      backAlternates: scan.backAlternates ?? null,
      cert: scan.barcodeCert ?? null,
      ...(scan.boxes ? { boxes: scan.boxes } : {}),
      ...(scan.confidences ? { confidences: scan.confidences } : {}),
      ...(scan.sources ? { sources: scan.sources } : {}),
    },
    SCAN_DIRECTORY,
  );
}

async function topOf(scan: BakeoffCase): Promise<{ capture: ScanCapture; match: ScanMatch | undefined }> {
  const capture = captureOf(scan);
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = [...(scan.checklist ?? []), ...(key ? await loadChecklistsFor(key) : [])];
  const match = rankScanMatches(read, scan.rows ?? [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: scan.titles ?? [], checklists }).matches[0];
  return { capture, match };
}

describe("the photo check over the bake-off scans", () => {
  it("only ever asks about a raw card whose version is open, and a truthful answer is never made wrong", async () => {
    const tally = { scans: 0, slabs: 0, raw: 0, asked: 0, settledRight: 0, leftOpen: 0, wrong: [] as string[], why: {} as Record<string, number> };
    for (const scan of ALL_CASES) {
      const { capture, match } = await topOf(scan);
      tally.scans += 1;
      const slab = capture.kind === "slab" || Boolean(match?.grade);
      if (slab) tally.slabs += 1;
      else tally.raw += 1;
      const ask = aiCheckRequestFor(capture, match);
      if (!ask) continue;
      tally.asked += 1;
      // Slabs follow the label, and a version the scan read is never asked about again.
      assert.ok(!slab, `${scan.name}: a slab was asked about`);
      assert.equal(match!.parallel, "", `${scan.name}: a read version was asked about`);
      assert.ok(ask.choices.length >= 2, scan.name);

      // A model that tells the truth: the card's real version, said with confidence.
      const truth = scan.truth.parallel || "Base";
      const honest = settleFromAnswer(ask.choices, { version: truth, confident: true }, ask.card);
      if (honest.status === "settled") {
        const right = norm(honest.version.name) === norm(truth) || (scan.truth.parallelAlso ?? []).some((name) => norm(name) === norm(honest.version.name));
        if (right) tally.settledRight += 1;
        else tally.wrong.push(`${scan.name}: ${honest.version.name} for ${truth}`);
        // A print run is only ever the one the card showed.
        assert.equal(honest.version.serialRun ?? null, honest.version.runVaries ? (honest.version.serialRun ?? null) : ask.card.serialRun, scan.name);
      } else {
        tally.leftOpen += 1;
        tally.why[honest.reason] = (tally.why[honest.reason] ?? 0) + 1;
      }

      // Whatever a model says, what comes back is on this card's own list, is never Base, and fits the run the card printed.
      for (const answer of [...ask.choices.map((option) => option.name), "Not sure", "Superfractor Mojo Wave", ""]) {
        const outcome = settleFromAnswer(ask.choices, { version: answer, confident: true }, ask.card);
        if (outcome.status !== "settled") continue;
        assert.ok(ask.choices.some((option) => option.name === outcome.version.name), `${scan.name}: ${answer} is not on the list`);
        assert.notEqual(norm(outcome.version.name), "base", `${scan.name}: settled as Base`);
        if (!outcome.version.runVaries) assert.equal(outcome.version.serialRun, ask.card.serialRun, `${scan.name}: ${answer} at a run the card didn't print`);
      }
    }
    console.log(
      `photo check over the bake-off: ${tally.scans} scans (${tally.raw} raw, ${tally.slabs} slabs); it would ask about ${tally.asked}; ` +
        `a truthful model settles ${tally.settledRight} right, ${tally.leftOpen} stay open (${JSON.stringify(tally.why)}), ${tally.wrong.length} wrong`,
    );
    assert.deepEqual(tally.wrong, []);
    assert.ok(tally.asked > 0, "the bake-off has scans the check would run on");
  });
});
