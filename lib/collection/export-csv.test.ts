import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";
import {
  COLLECTION_EXPORT_HEADER,
  buildCollectionCsv,
  collectionExportFilename,
  lastShownAmount,
} from "./export-csv";

/**
 * A collector's own cards, as fixtures. Nothing here is a real account or a live price.
 */

function card(partial: Partial<SportsCard> & Pick<SportsCard, "id">): SportsCard {
  return {
    playerName: "",
    year: 0,
    yearLabel: "",
    setBrand: "",
    setIsCustom: false,
    cardNumber: "",
    noNumber: false,
    grade: "",
    parallel: "",
    parallelIsCustom: false,
    serialRun: null,
    serialNo: null,
    isRookie: false,
    isAuto: false,
    isRelic: false,
    conditionType: "raw",
    gradeQualifier: "",
    certNumber: "",
    sport: "Basketball",
    purchasePrice: null,
    purchaseDate: "",
    estimatedSellPrice: 0,
    sellPrice: null,
    sellDate: null,
    notes: "",
    photoDataUrl: null,
    accent: "#7c5cff",
    createdAt: "",
    updatedAt: "",
    ...partial,
  };
}

function ok(median: number, nSales = 5): CardValueResult {
  return { status: "ok", median, low: median, high: median, nSales, matchedAt: null };
}

const WHEN = new Date("2026-12-16T12:00:00.000Z");

/**
 * RFC 4180, enough to read our own file back. A field is quoted only when its
 * first character is a double quote. A quote inside a quoted field is "".
 */
function parseCsv(text: string): string[][] {
  let src = text;
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const char = src[i];
    if (quoted) {
      if (char === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
        continue;
      }
      field += char;
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && src[i + 1] === "\n") i += 1;
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  return records;
}

const slab = card({
  id: "slab",
  playerName: "Jabari Smith Jr.",
  year: 2022,
  yearLabel: "2022-23",
  setBrand: "Panini Prizm",
  cardNumber: "228",
  parallel: "Red Ice",
  serialNo: 24,
  serialRun: 99,
  conditionType: "graded",
  grade: "PSA 10",
  gradeQualifier: "",
  certNumber: "88442211",
  createdAt: "2024-06-02T15:04:05.000Z",
});

const raw = card({
  id: "raw",
  playerName: 'Doncic, Luka "The Don"',
  year: 2018,
  yearLabel: "2018",
  setBrand: "Prizm\nChrome",
  cardNumber: "280",
  noNumber: true,
  parallel: "",
  conditionType: "raw",
  grade: "Raw",
  certNumber: "",
  createdAt: "2025-01-09T08:00:00.000Z",
});

describe("collection CSV", () => {
  it("writes the header, then a slab and a raw card, and escapes commas, quotes and newlines", () => {
    const file = buildCollectionCsv(
      [
        { card: slab, value: ok(125) },
        { card: raw, value: null },
      ],
      WHEN,
    );
    assert.ok(file);
    assert.equal(file.filename, "slabhold-collection-2026-12-16.csv");
    assert.equal(file.filename, collectionExportFilename(WHEN));
    assert.equal(file.text.charCodeAt(0), 0xfeff);
    const body = file.text.slice(1);
    assert.equal(
      body,
      [
        COLLECTION_EXPORT_HEADER,
        "Jabari Smith Jr.,2022-23,Panini Prizm,228,Red Ice,24/99,PSA,10,88442211,2024-06-02,125.00",
        '"Doncic, Luka ""The Don""",2018,"Prizm\nChrome",,,,,,,2025-01-09,',
        "",
      ].join("\r\n"),
    );
    assert.equal(
      COLLECTION_EXPORT_HEADER,
      "player,year,set,card number,parallel,serial,grader,grade,cert,date added,last value shown",
    );
  });

  it("leaves a missing value, a print run with no copy number, and a blank date empty", () => {
    const numbered = card({
      id: "run",
      playerName: "Victor Wembanyama",
      year: 2024,
      yearLabel: "2024-25",
      setBrand: "Topps Chrome",
      cardNumber: "1",
      parallel: "Base",
      serialRun: 150,
      conditionType: "raw",
      grade: "Raw",
      createdAt: "not-a-date",
    });
    const file = buildCollectionCsv([{ card: numbered, value: { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: null } }], WHEN);
    assert.ok(file);
    const row = file.text.slice(1).split("\r\n")[1];
    assert.equal(row, "Victor Wembanyama,2024-25,Topps Chrome,1,Base,/150,,,,," );
  });

  it("uses the sell price once a card is sold, and a trusted median while it is held", () => {
    assert.equal(lastShownAmount(slab, ok(125)), 125);
    assert.equal(lastShownAmount(raw, null), null);
    assert.equal(
      lastShownAmount(raw, { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: null }),
      null,
    );
    const sold = card({
      id: "sold",
      sellPrice: 40,
      sellDate: "2026-02-01",
      soldAt: "2026-02-01T00:00:00.000Z",
    });
    assert.equal(lastShownAmount(sold, ok(999)), 40);
  });

  it("does not build a file when the collection is empty", () => {
    assert.equal(buildCollectionCsv([], WHEN), null);
  });

  it("prefixes a text cell that could run as a formula, and leaves the price a number", () => {
    const formula = card({
      id: "formula",
      playerName: '=HYPERLINK("http://evil.example","click")',
      year: 2024,
      yearLabel: "@2024",
      setBrand: "+1",
      cardNumber: "\t12",
      parallel: "-Red",
      conditionType: "raw",
      grade: "Raw",
      certNumber: "\r8844",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const file = buildCollectionCsv([{ card: formula, value: ok(12.5) }], WHEN);
    assert.ok(file);
    const row = file.text.slice(1).split("\r\n")[1];
    assert.equal(
      row,
      [
        `"'=HYPERLINK(""http://evil.example"",""click"")"` ,
        "'@2024",
        "'+1",
        "'\t12",
        "'-Red",
        "",
        "",
        "",
        `"'\r8844"`,
        "2026-01-02",
        "12.50",
      ].join(","),
    );
    assert.match(row, /,12\.50$/);
    assert.doesNotMatch(row, /'12\.50/);
  });

  it("parses a formula name back into 11 fields, with the apostrophe inside the cell", () => {
    const formula = card({
      id: "hyperlink",
      playerName: '=HYPERLINK("http://evil.example","click")',
      year: 2024,
      yearLabel: "2024",
      setBrand: "Prizm",
      cardNumber: "12",
      parallel: "Base",
      conditionType: "raw",
      grade: "Raw",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const file = buildCollectionCsv([{ card: formula, value: ok(12.5) }], WHEN);
    assert.ok(file);
    const records = parseCsv(file.text);
    assert.equal(records.length, 2);
    const fields = records[1];
    assert.equal(fields.length, 11);
    assert.equal(fields[0], `'=HYPERLINK("http://evil.example","click")`);
    assert.equal(fields[10], "12.50");
    assert.equal(fields[10].includes("'"), false);
    assert.equal(fields[10].includes('"'), false);
  });

  it("round-trips a tab and a carriage return inside the cell, one record per card", () => {
    const marked = card({
      id: "marked",
      playerName: "Fixture Player",
      year: 2024,
      yearLabel: "2024",
      setBrand: "Prizm",
      cardNumber: "\t12",
      parallel: "Base",
      conditionType: "raw",
      grade: "Raw",
      certNumber: "\r8844",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const plain = card({
      id: "plain",
      playerName: "Jabari Smith Jr.",
      year: 2022,
      yearLabel: "2022-23",
      setBrand: "Panini Prizm",
      cardNumber: "228",
      createdAt: "2024-06-02T15:04:05.000Z",
    });
    const file = buildCollectionCsv(
      [
        { card: marked, value: ok(12.5) },
        { card: plain, value: null },
      ],
      WHEN,
    );
    assert.ok(file);
    const records = parseCsv(file.text);
    assert.equal(records.length, 3);
    assert.equal(records[1].length, 11);
    assert.equal(records[1][3], "'\t12");
    assert.equal(records[1][8], "'\r8844");
    assert.equal(records[2].length, 11);
  });

  it("leaves a normal row unchanged when nothing risky starts a cell", () => {
    const file = buildCollectionCsv([{ card: slab, value: ok(125) }], WHEN);
    assert.ok(file);
    const line = file.text.slice(1).split("\r\n")[1];
    assert.equal(line, "Jabari Smith Jr.,2022-23,Panini Prizm,228,Red Ice,24/99,PSA,10,88442211,2024-06-02,125.00");
    const fields = parseCsv(file.text)[1];
    assert.equal(fields[0], "Jabari Smith Jr.");
    assert.equal(fields[10], "125.00");
    assert.ok(fields.every((field) => !field.startsWith("'")));
  });

  it("round-trips a parallel that starts with a dash as text", () => {
    const dashed = card({
      id: "dash",
      playerName: "Fixture Player",
      year: 2024,
      yearLabel: "2024",
      setBrand: "Prizm",
      cardNumber: "1",
      parallel: "-Red",
      conditionType: "raw",
      grade: "Raw",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const file = buildCollectionCsv([{ card: dashed, value: ok(12.5) }], WHEN);
    assert.ok(file);
    const fields = parseCsv(file.text)[1];
    assert.equal(fields.length, 11);
    assert.equal(fields[4], "'-Red");
    assert.equal(fields[10], "12.50");
  });
});
