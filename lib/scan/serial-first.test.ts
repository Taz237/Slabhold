import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProductRecord } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { initialChoice } from "./confirm";
import { rankScanMatches } from "./match";
import { scanReadFrom } from "./session";
import { versionFromSerial } from "./version-list";

/**
 * A raw card's serial and its finish are read before a parallel is named.
 * Hand-made lists and reads. Not a logged scan, and not a real collector's card.
 */

const LIST: ProductRecord = {
  sport: "Basketball",
  yearLabel: "2024-25",
  product: "Topps Chrome",
  manufacturer: "Topps",
  parallels: [
    { subset: "Base", name: "Base", serialRun: null },
    { subset: "Base", name: "Fuchsia Border", serialRun: 299 },
    { subset: "Base", name: "Gold", serialRun: 50 },
    { subset: "Base", name: "Gold Refractor", serialRun: 50 },
    { subset: "Base", name: "Orange Refractor", serialRun: 50 },
    { subset: "Base", name: "Speckle Refractor", serialRun: 299 },
    { subset: "Base", name: "Green Refractor", serialRun: 97 },
    { subset: "Base", name: "Purple Refractor", serialRun: 97 },
    { subset: "Base", name: "Green", serialRun: 99 },
    { subset: "Base", name: "Green Prizm", serialRun: 99 },
    { subset: "Base", name: "Blue Rainbow", serialRun: 150 },
    { subset: "Base", name: "Blue Holo Foil", serialRun: 150 },
  ],
};

const PAPER: ProductRecord = {
  sport: "Basketball",
  yearLabel: "2024-25",
  product: "Topps",
  manufacturer: "Topps",
  parallels: [
    { subset: "Base", name: "Base", serialRun: null },
    { subset: "Base", name: "Gold", serialRun: 50 },
    { subset: "Base", name: "Gold Refractor", serialRun: 50 },
    { subset: "Base", name: "Green", serialRun: 99 },
  ],
};

function top(front: string[], products: ProductRecord[] = [LIST], border: string | null = null) {
  const read = scanReadFrom({ lines: front, backLines: null, kind: "card", image: null, border }, SCAN_DIRECTORY);
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products, soldTitles: [] }).matches[0];
}

const names = (match: NonNullable<ReturnType<typeof top>>) => match.parallelOptions.map((option) => option.name);

describe("a raw card's serial is read before the parallel", () => {
  it("a print run the list doesn't have stays on the card, and the version stays open instead of Base", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/175"]);
    assert.equal(match?.serialRun, 175);
    assert.equal(match?.serialNo, "24");
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.equal(initialChoice(match!), null);
    assert.ok(!names(match!).includes("Base"));
  });

  it("two different parallels at the same run stay unpicked: Blue Rainbow and Blue Holo Foil", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/150"], [LIST], "blue");
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.equal(match?.serialRun, 150);
    assert.equal(initialChoice(match!), null);
    assert.equal(versionFromSerial(match!), null);
    assert.ok(names(match!).includes("Blue Rainbow"));
    assert.ok(names(match!).includes("Blue Holo Foil"));
    assert.ok(!names(match!).includes("Base"));
  });

  it("the only parallel at the run is named when nothing read disagrees", () => {
    const only: ProductRecord = {
      ...LIST,
      parallels: [
        { subset: "Base", name: "Base", serialRun: null },
        { subset: "Base", name: "Green Refractor", serialRun: 97 },
      ],
    };
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "15/97"], [only]);
    assert.equal(match?.parallel, "Green Refractor");
    assert.equal(match?.serialRun, 97);
    assert.notEqual(match?.sureness.parallel, "unsure");
  });
});

describe("a finish word that was actually read", () => {
  it("a paper parallel at the run gives way when the card says refractor and one chrome version fits", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "137/299", "REFRACTOR"]);
    assert.equal(match?.serialRun, 299);
    assert.equal(match?.parallel, "Speckle Refractor");
    assert.notEqual(match?.parallel, "Fuchsia Border");
    assert.notEqual(match?.parallel, "Base");
  });

  it("refractor with two chrome versions at the run picks neither", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/50", "REFRACTOR"]);
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.equal(match?.serialRun, 50);
    assert.equal(initialChoice(match!), null);
    assert.equal(versionFromSerial(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
    assert.ok(!names(match!).includes("Gold"));
    assert.ok(!names(match!).includes("Base"));
  });

  it("the only parallel at the run is left open when the card says refractor and that parallel is paper", () => {
    const paperOnly: ProductRecord = {
      ...LIST,
      parallels: [
        { subset: "Base", name: "Base", serialRun: null },
        { subset: "Base", name: "Fuchsia Border", serialRun: 299 },
        { subset: "Base", name: "Speckle Refractor", serialRun: 199 },
      ],
    };
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "137/299", "REFRACTOR"], [paperOnly]);
    assert.equal(match?.serialRun, 299);
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.notEqual(match?.parallel, "Fuchsia Border");
    assert.equal(initialChoice(match!), null);
    assert.equal(versionFromSerial(match!), null);
  });

  it("holo on the card names Blue Holo Foil when that is the only holo at the run", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/150", "HOLO"]);
    assert.equal(match?.parallel, "Blue Holo Foil");
    assert.equal(match?.serialRun, 150);
    assert.notEqual(match?.parallel, "Blue Rainbow");
  });

  it("foil on the card names Blue Holo Foil when that is the only foil at the run", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/150", "FOIL"]);
    assert.equal(match?.parallel, "Blue Holo Foil");
    assert.equal(match?.serialRun, 150);
  });

  it("prizm on a card that is not a Prizm set names the prizm version at that run", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "10/99", "GREEN PRIZM"]);
    assert.equal(match?.parallel, "Green Prizm");
    assert.equal(match?.serialRun, 99);
    assert.notEqual(match?.parallel, "Green");
  });

  it("chrome read on a paper set names the chrome version at that run", () => {
    const match = top(["2024-25 TOPPS", "VICTOR WEMBANYAMA", "#1", "24/50", "CHROME"], [PAPER]);
    assert.equal(match?.setBrand, "Topps");
    assert.equal(match?.parallel, "Gold Refractor");
    assert.equal(match?.serialRun, 50);
    assert.notEqual(match?.parallel, "Gold");
    assert.notEqual(match?.parallel, "Base");
  });

  it("paper read on the only chrome parallel at the run leaves the version open", () => {
    const chromeOnly: ProductRecord = {
      ...LIST,
      parallels: [
        { subset: "Base", name: "Base", serialRun: null },
        { subset: "Base", name: "Gold", serialRun: 10 },
        { subset: "Base", name: "Gold Refractor", serialRun: 50 },
      ],
    };
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/50", "PAPER"], [chromeOnly]);
    assert.equal(match?.serialRun, 50);
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.notEqual(match?.parallel, "Gold Refractor");
    assert.equal(versionFromSerial(match!), null);
  });

  it("a green border still names the green refractor when the card never says a finish", () => {
    const match = top(["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "15/97"], [LIST], "green");
    assert.equal(match?.parallel, "Green Refractor");
    assert.equal(match?.serialRun, 97);
    assert.equal(match?.parallelSource, "card");
  });
});

/**
 * Two chrome parallels share /50. The card says chrome, not which one.
 * Hand-made titles. Not a logged scan.
 */
const CHROME_PAIR: ProductRecord = {
  sport: "Basketball",
  yearLabel: "2024-25",
  product: "Topps",
  manufacturer: "Topps",
  parallels: [
    { subset: "Base", name: "Base", serialRun: null },
    { subset: "Base", name: "Gold", serialRun: 50 },
    { subset: "Base", name: "Gold Refractor", serialRun: 50 },
    { subset: "Base", name: "Orange Refractor", serialRun: 50 },
    { subset: "Base", name: "Green Refractor", serialRun: 99 },
  ],
};

const CHROME_CARD = ["2024-25 TOPPS", "VICTOR WEMBANYAMA", "#1", "24/50", "CHROME"];

function titled(front: string[], titles: string[], products: ProductRecord[] = [CHROME_PAIR]) {
  const read = scanReadFrom({ lines: front, backLines: null, kind: "card", image: null }, SCAN_DIRECTORY);
  return rankScanMatches(read, [], {
    directory: SCAN_DIRECTORY,
    products,
    soldTitles: titles.map((title) => ({ title })),
  }).matches[0];
}

const repeat = (title: string, count: number) => Array.from({ length: count }, () => title);
const GOLD_TITLE = "2024-25 Topps Victor Wembanyama Gold Refractor #1 /50";
const ORANGE_TITLE = "2024-25 Topps Victor Wembanyama Orange Refractor #1 /50";
const GREEN_TITLE = "2024-25 Topps Victor Wembanyama Green Refractor #1 /50";

describe("sold titles when a finish fits more than one parallel", () => {
  it("stays open when the titles lean to one of the two parallels at the run", () => {
    const match = titled(CHROME_CARD, [...repeat(GOLD_TITLE, 3), ORANGE_TITLE]);
    assert.equal(match?.setBrand, "Topps");
    assert.equal(match?.serialRun, 50);
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    assert.notEqual(match?.parallelSource, "sales");
    assert.equal(match?.colorRunOpen, true);
    assert.equal(initialChoice(match!), null);
    assert.equal(versionFromSerial(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
    assert.ok(!names(match!).includes("Base"));
    assert.ok(!names(match!).includes("Gold"));
  });

  it("stays open when the titles split between the two parallels at the run", () => {
    const match = titled(CHROME_CARD, [...repeat(GOLD_TITLE, 2), ...repeat(ORANGE_TITLE, 2)]);
    assert.equal(match?.parallel, "");
    assert.equal(match?.serialRun, 50);
    assert.equal(initialChoice(match!), null);
    assert.equal(versionFromSerial(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
  });

  it("stays open when every title names a parallel the list prints to a different run", () => {
    const match = titled(CHROME_CARD, repeat(GREEN_TITLE, 3));
    assert.equal(match?.parallel, "");
    assert.equal(match?.serialRun, 50);
    assert.notEqual(match?.parallel, "Green Refractor");
    assert.equal(initialChoice(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
    assert.ok(!names(match!).includes("Green Refractor"));
  });

  it("stays open when the titles lean to a parallel that is not printed to this run", () => {
    const match = titled(CHROME_CARD, [...repeat(GREEN_TITLE, 3), ORANGE_TITLE]);
    assert.equal(match?.parallel, "");
    assert.equal(match?.serialRun, 50);
    assert.notEqual(match?.parallel, "Green Refractor");
    assert.equal(initialChoice(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
    assert.ok(!names(match!).includes("Green Refractor"));
    assert.ok(!names(match!).includes("Base"));
  });

  it("names the parallel when every title names that one and the list prints it to this run", () => {
    const match = titled(CHROME_CARD, [...repeat(GOLD_TITLE, 2), "2024-25 Topps Victor Wembanyama Gold Refractor #1 8/50"]);
    assert.equal(match?.parallel, "Gold Refractor");
    assert.equal(match?.serialRun, 50);
    assert.equal(match?.parallelSource, "sales");
    assert.notEqual(match?.sureness.parallel, "unsure");
    assert.notEqual(match?.parallel, "Orange Refractor");
    assert.notEqual(match?.parallel, "Gold");
    assert.notEqual(match?.parallel, "Base");
  });

  it("a refractor read with two refractors at the run stays open when the titles lean", () => {
    const match = titled(
      ["2024-25 TOPPS CHROME", "VICTOR WEMBANYAMA", "#1", "24/50", "REFRACTOR"],
      [
        ...repeat("2024-25 Topps Chrome Victor Wembanyama Gold Refractor #1 /50", 3),
        "2024-25 Topps Chrome Victor Wembanyama Orange Refractor #1 /50",
      ],
      [LIST],
    );
    assert.equal(match?.parallel, "");
    assert.equal(match?.serialRun, 50);
    assert.equal(initialChoice(match!), null);
    assert.ok(names(match!).includes("Gold Refractor"));
    assert.ok(names(match!).includes("Orange Refractor"));
    assert.ok(!names(match!).includes("Base"));
  });
});
