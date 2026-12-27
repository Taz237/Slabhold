import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData, parallelsIn } from "@/lib/cards/product-data";
import { COLOR_LABEL, ASK_CHIPS_MAX, ASK_COLORS, ASK_RUNS_SHOWN, askStep, backTo, colorsOf, fitsAnswers, quickRuns, rowsLeft, runAnswer, typedRun, type AskAnswers } from "./version-ask";
import type { VersionRow } from "./version-list";

const row = (name: string, serialRun: number | null = null, extra: Partial<VersionRow> = {}): VersionRow => ({ name, serialRun, nSales: 0, lastPriceCents: null, lead: false, ...extra });

/** A set in the shape of a big Prizm: plain finishes, colors with and without a number. */
const SET = [
  row("Base"), row("Silver"), row("Hyper"), row("Red White and Blue"), row("Green"), row("Green Wave"), row("Blue Ice"),
  row("Red", 299), row("Blue", 199), row("Blue Wave", 199), row("Purple", 99), row("Purple Ice", 99), row("Orange", 49), row("Gold", 10), row("Gold Vinyl", 1), row("Black", 1),
];
const names = (rows: readonly VersionRow[]) => rows.map((item) => item.name);

describe("the questions", () => {
  it("number first, then color, then the versions left", () => {
    const first = askStep(SET, {});
    assert.deepEqual(first, { kind: "number", runs: [299, 199, 99, 49, 10, 1], canBePlain: true, base: SET[0] });
    const second = askStep(SET, { run: "none" });
    assert.ok(second.kind === "color");
    // A color with one version is that version by name. Base comes first.
    assert.deepEqual(second.choices.map((choice) => (choice.kind === "version" ? choice.row.name : `${choice.color}:${choice.count}`)), ["Base", "silver:2", "Red White and Blue", "green:2", "blue:2"]);
    const last = askStep(SET, { run: "none", color: "blue" });
    assert.ok(last.kind === "chips");
    assert.deepEqual(names(last.rows), ["Red White and Blue", "Blue Ice"]);
  });

  it("skips straight to the versions once few are left, and never asks what can't narrow", () => {
    const left = askStep(SET, { run: 199 });
    assert.ok(left.kind === "chips");
    assert.deepEqual(names(left.rows), ["Blue", "Blue Wave"]);
    assert.equal(askStep(SET.slice(0, ASK_CHIPS_MAX), {}).kind, "chips");
    // A list with no print runs on it (some sets have none yet): the number would say nothing.
    assert.equal(askStep(SET.map((item) => ({ ...item, serialRun: null })), {}).kind, "color");
    assert.equal(askStep(SET.map((item) => ({ ...item, serialRun: 99 })), {}).kind, "color");
  });

  it("Not sure skips a question and keeps every version", () => {
    assert.equal(askStep(SET, { run: "unsure" }).kind, "color");
    const all = askStep(SET, { run: "unsure", color: "unsure" });
    assert.ok(all.kind === "chips" && all.rows.length === SET.length);
  });

  it("a card that is always numbered is never offered as not numbered", () => {
    const step = askStep(SET.filter((item) => item.serialRun != null), {});
    assert.ok(step.kind === "number" && !step.canBePlain && step.base === null);
  });

  it("Base is offered on the first question, but never a numbered one", () => {
    const numbered = [row("Base", 399), ...SET.slice(1)];
    const step = askStep(numbered, {});
    assert.ok(step.kind === "number" && step.canBePlain && step.base === null);
    // Sales alone say "Base" on a card whose list has none (an autograph): never offered up front.
    const sales = askStep([...SET.slice(1), row("Base", null, { fromSales: true })], {});
    assert.ok(sales.kind === "number" && sales.base === null);
    const plain = askStep(SET, {});
    assert.equal(plain.kind === "number" && plain.base?.name, "Base");
  });

  it("calls the finishes with no color word Silver / Holo", () => {
    assert.equal(COLOR_LABEL.silver, "Silver / Holo");
  });

  it("a number our list doesn't have is said, never matched to the closest one", () => {
    assert.equal(runAnswer(SET, 75), "other");
    assert.equal(runAnswer(SET, 99), 99);
    assert.deepEqual(askStep(SET, { run: "other" }), { kind: "unlisted" });
    const varies = [...SET, row("Stat Line", null, { runVaries: true })];
    const step = askStep(varies, { run: "other" });
    assert.ok(step.kind === "chips");
    assert.deepEqual(names(step.rows), ["Stat Line"]);
    assert.ok(names(rowsLeft(varies, { run: 99 })).includes("Stat Line"));
    assert.ok(!names(rowsLeft(varies, { run: "none" })).includes("Stat Line"));
  });

  it("a version only the sales name joins the chips and doesn't bring a question back", () => {
    const step = askStep([...SET.slice(0, ASK_CHIPS_MAX), row("Snakeskin", null, { fromSales: true })], {});
    assert.ok(step.kind === "chips" && step.rows.length === ASK_CHIPS_MAX + 1);
  });

  it("going back drops the later answer too", () => {
    assert.deepEqual(backTo({ run: "none", color: "blue" }, "run"), {});
    assert.deepEqual(backTo({ run: "none", color: "blue" }, "color"), { run: "none" });
  });

  it("knows when a version suggested later fits what was already said", () => {
    assert.equal(fitsAnswers(SET, { run: "none" }, "Silver"), true);
    assert.equal(fitsAnswers(SET, { run: 99 }, "Silver"), false);
  });
});

describe("the number", () => {
  it("shows the commonest runs, biggest first, and the rest are typed", () => {
    const many = [500, 400, 300, 299, 250, 225, 199, 150, 99, 75, 50, 25, 10, 5, 1].map((run) => row(`Run ${run}`, run));
    const runs = quickRuns([...many, row("Gold", 10), row("Black", 1), row("Red", 99)]);
    assert.equal(runs.length, ASK_RUNS_SHOWN);
    assert.deepEqual(runs, [...runs].sort((a, b) => b - a));
    for (const run of [99, 10, 1]) assert.ok(runs.includes(run));
  });

  it("reads 99, /99 and 12/99 as 99", () => {
    assert.deepEqual(["99", "/99", "12/99", " 012 / 099 "].map(typedRun), [99, 99, 99, 99]);
    assert.deepEqual(["", "abc", "0", "/"].map(typedRun), [null, null, null, null]);
  });
});

describe("colors", () => {
  it("a version is found from every color it shows", () => {
    assert.deepEqual(colorsOf("Black Gold"), ["gold", "black"]);
    assert.deepEqual(colorsOf("Red White and Blue"), ["red", "blue", "white", "multi"]);
    assert.deepEqual(colorsOf("Aqua Refractor"), ["aqua", "blue"]);
    assert.deepEqual(colorsOf("Padparadscha Sapphire"), ["orange", "pink"]);
  });

  it("a finish with no color word is Silver / Holo, a pattern is under both, and Base under none", () => {
    for (const name of ["Refractor", "Hyper", "Mojo", "Holo"]) assert.deepEqual(colorsOf(name), ["silver"], name);
    assert.deepEqual(colorsOf("Tie-Dye"), ["silver", "multi"]);
    assert.deepEqual(colorsOf("Base"), []);
  });
});

describe("every version on every list we have", () => {
  it("is reached by its own number and any of its own colors, in 3 taps or fewer, and is never lost", async () => {
    const lost: string[] = [];
    let checked = 0;
    for (const product of await loadProductData()) {
      const rows = parallelsIn([product], product.sport, product.yearLabel, product.product, "150").map((item) => row(item.name, item.serialRun, item.runVaries ? { runVaries: true } : {}));
      if (rows.length < 2) continue;
      for (const version of rows) {
        const where = `${product.yearLabel} ${product.product} ${version.name}`;
        for (const color of colorsOf(version.name).length > 0 ? colorsOf(version.name) : [ASK_COLORS[0]]) {
          checked += 1;
          let answers: AskAnswers = {};
          let found = false;
          for (let taps = 1; taps <= 3 && !found; taps += 1) {
            const step = askStep(rows, answers);
            if (step.kind === "number") answers = { run: version.serialRun ?? (version.runVaries ? "other" : "none") };
            else if (step.kind === "chips") {
              found = step.rows.some((item) => item.name === version.name);
              break;
            } else if (step.kind === "color") {
              found = step.choices.some((choice) => choice.kind === "version" && choice.row.name === version.name);
              answers = { ...answers, color };
              if (!found && !step.choices.some((choice) => choice.kind === "color" && choice.color === color)) break;
            } else break;
          }
          if (!found) lost.push(`${where} (${color})`);
        }
      }
    }
    assert.ok(checked > 4000, `${checked}`);
    assert.deepEqual(lost, []);
  });
});
