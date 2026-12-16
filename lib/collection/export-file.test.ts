import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";
import { EMPTY_COLLECTION_EXPORT } from "./export-csv";
import { deliverCollectionFile, valuesForExport } from "./export-file";

function card(partial: Partial<SportsCard> & Pick<SportsCard, "id">): SportsCard {
  return {
    playerName: "Fixture Player",
    year: 2024,
    yearLabel: "2024",
    setBrand: "Prizm",
    setIsCustom: false,
    cardNumber: "1",
    noNumber: false,
    grade: "Raw",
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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function ok(median: number): CardValueResult {
  return { status: "ok", median, low: median, high: median, nSales: 5, matchedAt: null };
}

const file = { filename: "slabhold-collection-2026-12-16.csv", text: "\uFEFFplayer\r\n" };

describe("delivering the collection file", () => {
  it("shares a file when the sheet can take one, and does not also download", async () => {
    const shared: { name: string; type: string; title: string }[] = [];
    let downloads = 0;
    const result = await deliverCollectionFile(file, {
      share: async (data) => {
        shared.push({ name: data.files[0].name, type: data.files[0].type, title: data.title });
      },
      canShare: () => true,
      download: () => {
        downloads += 1;
      },
    });
    assert.equal(result, "shared");
    assert.equal(downloads, 0);
    assert.deepEqual(shared, [
      { name: file.filename, type: "text/csv;charset=utf-8", title: "Slabhold collection" },
    ]);
  });

  it("downloads when the sheet cannot take a file", async () => {
    let downloads = 0;
    let shares = 0;
    const result = await deliverCollectionFile(file, {
      share: async () => {
        shares += 1;
      },
      canShare: () => false,
      download: () => {
        downloads += 1;
      },
    });
    assert.equal(result, "downloaded");
    assert.equal(shares, 0);
    assert.equal(downloads, 1);
  });

  it("does not download when the collector cancels the sheet", async () => {
    let downloads = 0;
    const cancel = new Error("cancel");
    cancel.name = "AbortError";
    const result = await deliverCollectionFile(file, {
      share: async () => {
        throw cancel;
      },
      canShare: () => true,
      download: () => {
        downloads += 1;
      },
    });
    assert.equal(result, "cancelled");
    assert.equal(downloads, 0);
  });
});

describe("values for the spreadsheet", () => {
  const own = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";

  it("asks only for this collector's card ids, and keeps a value the page already has", async () => {
    const seen: string[] = [];
    const values = await valuesForExport(
      [card({ id: own }), card({ id: "local-card" }), card({ id: other })],
      {
        remembered: (id) => (id === other ? ok(40) : null),
        fetchImpl: async (url) => {
          seen.push(String(url));
          return new Response(
            JSON.stringify({
              values: {
                [own]: ok(18),
                [other]: ok(999),
                "not-ours": ok(1),
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      },
    );
    assert.deepEqual(seen, [`/api/card-values?ids=${encodeURIComponent(own)}`]);
    assert.equal(values.get(own)?.median, 18);
    assert.equal(values.get(other)?.median, 40);
    assert.equal(values.get("local-card"), null);
    assert.equal(values.has("not-ours"), false);
  });

  it("still exports when the value read fails, with those cells blank", async () => {
    const values = await valuesForExport([card({ id: own })], {
      remembered: () => null,
      fetchImpl: async () => new Response(null, { status: 500 }),
    });
    assert.equal(values.get(own), null);
  });
});

describe("where export lives", () => {
  it("is on collecting settings, including when preferences are unavailable", () => {
    const settings = readFileSync(join(process.cwd(), "components/collect-settings.tsx"), "utf8");
    assert.equal(settings.split("<ExportCollection />").length - 1, 2);
    assert.equal(EMPTY_COLLECTION_EXPORT, "No cards to export yet");
    assert.doesNotMatch(readFileSync(join(process.cwd(), "components/export-collection.tsx"), "utf8"), /\bfree\b/i);
  });
});
