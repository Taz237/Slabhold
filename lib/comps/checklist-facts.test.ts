import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKLIST_INDEX, loadChecklistFiles } from "@/lib/cards/checklist-load";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { loadProductData } from "@/lib/cards/product-data";
import { cardFacts, playerAtNumber } from "./checklist-facts";
import { buildSoldSearchPlan, titleMatchesCard, type MatchCard } from "./match";
import { checklistFilesNear, readPriceCard } from "./read-card";

const raw = { conditionType: "raw", grade: "Raw" } as const;
const edgecombe: MatchCard = { playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "YQ-3", parallel: "Orange Refractor", serialRun: 25, sport: "Basketball", ...raw };
const read = async (card: MatchCard) => (await readPriceCard(card, await loadProductData())).match;
const plan = async (card: MatchCard) => buildSoldSearchPlan(await read(card));

describe("the second search, with no card number", () => {
  it("runs for an insert, by its name", async () => {
    assert.deepEqual(await plan(edgecombe), { primary: "2025 Topps Chrome Edgecombe YQ-3 Orange", looser: "2025 Topps Chrome Edgecombe youthquake Orange", looserBelow: 3, capped: true });
  });

  it("never runs for a vague card", async () => {
    const vague: [string, MatchCard][] = [
      ["no card number", { ...edgecombe, cardNumber: "" }],
      ["marked as having no number", { ...edgecombe, noNumber: true }],
      ["no set", { ...edgecombe, setBrand: "" }],
      ["no sport", { ...edgecombe, sport: undefined }],
      ["no year", { ...edgecombe, year: 0, yearLabel: "" }],
      ["a number that isn't his", { ...edgecombe, cardNumber: "YQ-4" }],
      ["a set we have no checklist for", { ...edgecombe, setBrand: "Topps Nonsense" }],
      ["one name only", { ...edgecombe, playerName: "Edgecombe" }],
      ["a base card of a player with many cards in the set", { ...edgecombe, cardNumber: "253" }],
      ["saved as signed, but that insert isn't", { ...edgecombe, isAuto: true }],
      ["an insert named with plain words", { ...edgecombe, setBrand: "Topps Finest", cardNumber: "F-3" }],
    ];
    for (const [why, card] of vague) assert.notEqual((await plan(card)).capped, true, why);
  });

  it("a player's only card in the product needs a named parallel and a print run", async () => {
    const product: ChecklistProduct = { sport: "Football", yearLabel: "2025", product: "Panini Test", source: "", read: "", teams: [], sections: [{ name: "Base", cards: [["12", "Only Once", -1], ["13", "Has Two", -1]] }, { name: "Sky High", cards: [["SH-1", "Has Two", -1]] }] };
    const card: MatchCard = { playerName: "Only Once", year: 2025, yearLabel: "2025", setBrand: "Panini Test", cardNumber: "12", parallel: "Gold", serialRun: 10, sport: "Football", ...raw };
    const with_ = (of: MatchCard) => buildSoldSearchPlan({ ...of, facts: cardFacts([product], of) ?? undefined });
    assert.equal(with_(card).looser, "2025 Test Once Gold");
    assert.notEqual(with_({ ...card, parallel: "Base", serialRun: null }).capped, true);
    assert.notEqual(with_({ ...card, serialRun: null }).capped, true);
    assert.notEqual(with_({ ...card, playerName: "Has Two", cardNumber: "13" }).capped, true);
  });

  it("a card saved with no sport reads it off the one sport that has the set", async () => {
    const entry = CHECKLIST_INDEX.find((item) => item.product === "Topps Bob Ross" || /bob ross/i.test(item.product))!;
    const card: MatchCard = { ...edgecombe, setBrand: entry.product, yearLabel: entry.yearLabel, cardNumber: "66", sport: undefined };
    assert.ok((await read(card)).facts);
  });

  it("an insert that is another of his inserts plus a color needs its number", () => {
    const product: ChecklistProduct = { sport: "Football", yearLabel: "2025", product: "Panini Test", source: "", read: "", teams: [], sections: [{ name: "Nicknames", cards: [["3", "Daryl Johnston", -1]] }, { name: "Nicknames Gold", cards: [["2", "Daryl Johnston", -1]] }] };
    const card = { playerName: "Daryl Johnston", year: 2025, yearLabel: "2025", setBrand: "Panini Test", cardNumber: "2", parallel: "Gold", sport: "Football" };
    assert.equal(cardFacts([product], card)?.numberless, false);
  });

  it("does nothing when one of the lists didn't load, and says so", async () => {
    const { match, complete } = await readPriceCard(edgecombe, null, async (files) => (await loadChecklistFiles(files)).slice(1));
    assert.equal(match.facts, undefined);
    assert.equal(complete, false);
  });

  it("the same insert in the Update product keeps the number required", async () => {
    // Radiating Rookies is in Topps Chrome and in Topps Chrome Update, both #RR-3.
    const facts = (await read({ ...edgecombe, cardNumber: "RR-3" })).facts;
    assert.equal(facts?.insert, "radiating rookies");
    assert.equal(facts?.numberless, false);
  });
});

describe("a title with no card number", () => {
  const good = ["2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25", "VJ Edgecombe 2025-26 Topps Chrome Youthquake Orange 07/25 RC 76ers"];
  const bad: [string, string][] = [
    ["names no insert", "2025-26 Topps Chrome VJ Edgecombe Orange Refractor /25"],
    ["another insert", "2025-26 Topps Chrome VJ Edgecombe Helix Orange Refractor /25"],
    ["two inserts", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Helix Orange Refractor /25"],
    ["no print run", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor"],
    ["another run", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /99"],
    ["another color", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Gold Refractor /25"],
    ["another number", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25 #YQ-9"],
    ["last name only", "2025-26 Topps Chrome Edgecombe YouthQuake Orange Refractor /25"],
    ["another player", "2025-26 Topps Chrome Cooper Flagg YouthQuake Orange Refractor /25"],
    ["signed", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor Auto /25"],
    ["graded", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25 PSA 10"],
    ["no year", "Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25"],
    ["no set", "2025-26 VJ Edgecombe YouthQuake Orange Refractor /25"],
    ["the Update set", "2025-26 Topps Chrome Update VJ Edgecombe YouthQuake Orange Refractor /25"],
    ["signed, said another way", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor Signatures /25"],
    ["ink", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Ink Orange Refractor /25"],
    ["a patch", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor Jersey /25"],
    ["a dual", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Dual Orange Refractor /25"],
    ["a second player", "2025-26 Topps Chrome VJ Edgecombe Cooper Flagg YouthQuake Orange Refractor /25"],
    ["a second player joined", "2025-26 Topps Chrome VJ Edgecombe & YouthQuake Orange Refractor /25"],
    ["another product", "2025-26 Topps Chrome Sonic VJ Edgecombe YouthQuake Orange Refractor /25"],
    ["another number with no dash", "2025-26 Topps Chrome VJ Edgecombe YouthQuake YQ9 Orange Refractor /25"],
    ["another team", "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25 Lakers"],
    ["a lot", "Lot of 2 2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25"],
  ];
  it("counts when everything else says it is this card", async () => {
    const card = await read(edgecombe);
    for (const title of good) assert.equal(titleMatchesCard(title, card), true, title);
  });
  it("never counts when anything is off or missing", async () => {
    const card = await read(edgecombe);
    for (const [why, title] of bad) assert.equal(titleMatchesCard(title, card), false, why);
  });
});

describe("saved under Topps Chrome, but its insert is only in the Update set", () => {
  const card = { ...edgecombe, playerName: "2025-26 Topps Chrome Clutch City #YQ-3 VJ Edgecombe Orange /25" };
  it("counts Clutch City with or without Update, and never the YouthQuake at the same number", async () => {
    const match = await read(card);
    assert.equal(titleMatchesCard("2025-26 Topps Chrome Update VJ Edgecombe Clutch City Orange /25 #YQ-3", match), true);
    assert.equal(titleMatchesCard("2025-26 Topps Chrome VJ Edgecombe Clutch City Orange /25 #YQ-3", match), true);
    assert.equal(titleMatchesCard("2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange /25 #YQ-3", match), false);
  });
});

describe("names the search couldn't read", () => {
  it("a slip in the last name, when the card number says who it is", async () => {
    const typed = { playerName: "Caleb willimas blue glitter rated rookie", year: 2024, yearLabel: "2024", setBrand: "Panini Optic", cardNumber: "201", parallel: "Blue Glitter", sport: "Football", ...raw } as MatchCard;
    assert.equal((await read(typed)).playerName, "Caleb Williams");
    // The same name on somebody else's number, or a last name that is further off, stays as typed.
    assert.equal((await read({ ...typed, cardNumber: "202" })).playerName, typed.playerName);
    assert.equal((await read({ ...typed, playerName: "Caleb Wilson blue glitter" })).playerName, "Caleb Wilson blue glitter");
    assert.equal((await read({ ...typed, playerName: "Kaleb Williams" })).playerName, "Kaleb Williams");
    assert.equal((await read({ ...typed, playerName: "Caleb Williams Downtown" })).playerName, "Caleb Williams Downtown");
  });

  it("one letter changed is another player, not a slip", () => {
    const product: ChecklistProduct = { sport: "Basketball", yearLabel: "2025", product: "Panini Test", source: "", read: "", teams: [], sections: [{ name: "A", cards: [["1", "Nikola Jokic", -1], ["2", "Kevin Pillar", -1]] }] };
    const at = (playerName: string, cardNumber: string) => playerAtNumber([product], { playerName, year: 2025, yearLabel: "2025", setBrand: "Panini Test", cardNumber, sport: "Basketball" });
    assert.equal(at("Nikola Jovic", "1"), null);
    assert.equal(at("Kevin Millar", "2"), null);
    assert.equal(at("Nikola Jokci", "1"), "Nikola Jokic");
  });

  it("never picks between two players on one number", () => {
    const product: ChecklistProduct = { sport: "Football", yearLabel: "2025", product: "Panini Test", source: "", read: "", teams: [], sections: [{ name: "A", cards: [["1", "John Martin", -1]] }, { name: "B", cards: [["1", "John Marten", -1]] }] };
    assert.equal(playerAtNumber([product], { playerName: "John Martyn", year: 2025, yearLabel: "2025", setBrand: "Panini Test", cardNumber: "1", sport: "Football" }), null);
  });

  it("a pasted season saved as its second year", async () => {
    const pasted = { playerName: "2025-26 Topps x Bob Ross The Joy of Basketball – VJ Edgecombe RC (#66)", year: 2026, yearLabel: "2026", setBrand: "Topps x Bob Ross The Joy of Basketball", cardNumber: "66", parallel: "", sport: "Basketball", ...raw } as MatchCard;
    const card = await read(pasted);
    assert.deepEqual([card.playerName, card.yearLabel, card.setBrand], ["VJ Edgecombe", "2025-26", "Topps Bob Ross"]);
    assert.equal(titleMatchesCard("2025-26 Topps x Bob Ross The Joy of Basketball VJ Edgecombe RC #66", card), true);
    assert.equal(titleMatchesCard("2025-26 Topps VJ Edgecombe RC #66", card), false);
    // Any other year the owner saved stands.
    assert.equal((await read({ ...pasted, year: 2024, yearLabel: "2024" })).yearLabel, "2024");
  });

  it("\"of\" and \"St. Louis\" are words, and still a grade's qualifier beside one", async () => {
    const card = await read({ playerName: "Stan Musial", year: 1953, yearLabel: "1953", setBrand: "Bowman", cardNumber: "32", parallel: "Base", sport: "Baseball", ...raw });
    assert.equal(titleMatchesCard("1953 Bowman Stan Musial #32 St. Louis Cardinals Hall of Fame", card), true);
    const slab: MatchCard = { ...card, conditionType: "graded", grade: "PSA 8" };
    assert.equal(titleMatchesCard("1953 Bowman Stan Musial #32 St. Louis Cardinals PSA 8", slab), true);
    for (const title of ["1953 Bowman Stan Musial #32 PSA 8 (ST)", "1953 Bowman Stan Musial #32 PSA 8 ST", "1953 Bowman Stan Musial #32 PSA NM-MT 8 OF", "1953 BOWMAN STAN MUSIAL #32 PSA 8 (OF)", "1953 Bowman Stan Musial #32 PSA 8 OC", "1953 Bowman Stan Musial #32 PSA OF 8", "PSA 8 OF 1953 Bowman Stan Musial #32", "PSA: 8 OF 1953 Bowman Stan Musial #32", "PSA #8 OF 1953 Bowman Stan Musial #32", "PSA 8.0 OF 1953 Bowman Stan Musial #32", "Graded 8 OF 1953 Bowman Stan Musial #32 PSA", "PSA 8 OF 1953 BOWMAN #32 STAN MUSIAL", "PSA 8 OF 32 Stan Musial 1953 Bowman 32", "1953 Bowman Stan Musial #32 PSA 8 - OF", "1953 Bowman Stan Musial #32 PSA 8 [OF]", "1953 Bowman Stan Musial #32 PSA8 OF", "1953 Bowman Stan Musial #32 PSA 8 ST.", "1953 Bowman Stan Musial #32 St. Louis Cardinals PSA 8 ST"]) assert.equal(titleMatchesCard(title, slab), false, title);
  });
});

/**
 * The sweep: real checklist cards against every other card the same player has in the products a
 * seller could mix up. SWEEP=all checks every one (minutes); the test takes an even spread.
 */
describe("the sweep over our own checklists", () => {
  it("no other card of the player's is ever counted without its number", async () => {
    const all = process.env.SWEEP === "all";
    const products = await loadProductData();
    const recent = CHECKLIST_INDEX.filter((entry) => Number(entry.yearLabel.slice(0, 4)) >= 2018);
    let cards = 0;
    let tries = 0;
    let own = 0;
    const wrong: string[] = [];
    for (const [at, entry] of recent.entries()) {
      // SWEEP=all SHARD=0/3 takes a third of them.
      const [shard, shards] = (process.env.SHARD ?? "0/1").split("/").map(Number);
      if (all ? at % shards !== shard : at % 9 !== 0) continue;
      const year = Number(entry.yearLabel.slice(0, 4));
      const files = checklistFilesNear({ year, yearLabel: entry.yearLabel, setBrand: entry.product, sport: entry.sport });
      const lists = await loadChecklistFiles(files);
      const mine = lists.find((list) => list.product === entry.product);
      if (!mine) continue;
      const byPlayer = new Map<string, { list: ChecklistProduct; section: string; number: string }[]>();
      for (const list of lists) for (const section of list.sections) for (const [number, player] of section.cards) (byPlayer.get(player) ?? byPlayer.set(player, []).get(player)!).push({ list, section: section.name, number });
      const rows = mine.sections.flatMap((section) => section.cards.map(([number, player]) => ({ section: section.name, number, player })));
      for (const [index, row] of rows.entries()) {
        if (index % (all ? 5 : 41) !== 0) continue;
        const signed = /auto|signature/i.test(row.section);
        const relic = /relic|patch|material|jersey|swatch/i.test(row.section);
        for (const [parallel, serialRun] of [["Gold", 10], ["Base", null]] as const) {
          const saved: MatchCard = { playerName: row.player, year, yearLabel: entry.yearLabel, setBrand: entry.product, cardNumber: row.number, parallel, serialRun, isAuto: signed, isRelic: relic, sport: entry.sport, ...raw };
          const { match } = await readPriceCard(saved, products, async () => lists);
          if (!match.facts?.numberless) continue;
          cards += 1;
          // Sellers always say when a card is signed or has a patch.
          const title = (list: ChecklistProduct, section: string, said = section) =>
            `${entry.yearLabel} ${list.product} ${row.player} ${said}${parallel === "Base" ? "" : ` ${parallel} /${serialRun}`}${/auto|signature/i.test(section) ? " Auto" : ""}${/relic|patch|material|jersey|swatch/i.test(section) ? " Patch" : ""}`;
          if (titleMatchesCard(title(mine, row.section), match)) own += 1;
          for (const other of byPlayer.get(row.player) ?? []) {
            if (other.list === mine && other.number === row.number && other.section === row.section) continue;
            // The seller names the other card's insert, or leaves it out and the title reads as base.
            const texts = [title(other.list, other.section), title(other.list, other.section, "")];
            // Signed with no "Auto", the pair card, and a base card with the seller's praise behind it.
            if (/auto|signature/i.test(other.section)) texts.push(title(other.list, other.section).replace(/ Auto$/, ""));
            texts.push(`${title(other.list, "", "")} MVP Champion Hall of Fame Future Star Rookie SSP`);
            for (const text of texts) {
              tries += 1;
              if (titleMatchesCard(text, match)) wrong.push(`${entry.yearLabel} ${entry.product} #${row.number} ${row.section} <- ${text}`);
            }
          }
        }
      }
    }
    console.log(`# Sweep: ${cards} cards, ${tries} other-card titles, ${wrong.length} wrong; its own title counted for ${own}`);
    const kinds = new Map(wrong.map((line) => [line.split(" #")[0] + line.split("<-")[0].replace(/^.*#\S+/, ""), line]));
    for (const line of [...kinds.values()].slice(0, 60)) console.log(`#   WRONG: ${line}`);
    assert.ok(cards > 100, `only ${cards} cards`);
    assert.deepEqual(wrong, []);
  });
});

describe("the color has to be the card's, not the player's name", () => {
  it("Jalen Green and Coby White", async () => {
    const green = await read({ playerName: "Jalen Green", year: 2021, yearLabel: "2021-22", setBrand: "Donruss Optic", cardNumber: "17", parallel: "Green", serialRun: 25, sport: "Basketball", ...raw });
    assert.equal(green.facts?.numberless, true);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Jalen Green my house /25", green), false);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Jalen Green my house Green /25", green), true);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Jalen Green My House Jalen Green /25", green), false);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Jalen Green My House #17 /25", { ...green, runUnique: false }), false);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Green My House #17 /25", { ...green, runUnique: false }), false);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Jalen Green My House Green #17 /25", green), true);
    for (const end of ["#17 /25 Go Green", "#17 /25 Mr. Green"]) assert.equal(titleMatchesCard(`2021-22 Donruss Optic Jalen Green My House ${end}`, { ...green, runUnique: false }), false, end);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic GREEN, JALEN My House #17 /25 Jalen Green", { ...green, runUnique: false }), false);
    assert.equal(titleMatchesCard("2021-22 Donruss Optic Green Jalen Green My House #17 /25", green), true);
    const brown: MatchCard = { playerName: "A.J. Brown", year: 2023, yearLabel: "2023", setBrand: "Panini Prizm", cardNumber: "76", parallel: "Brown", sport: "Football", ...raw };
    assert.equal(titleMatchesCard("2023 Panini Prizm AJ Brown #76 AJ Brown RC", brown), false);
    assert.equal(titleMatchesCard("2023 Panini Prizm AJ Brown Brown #76", brown), true);
    const white = await read({ playerName: "Coby White", year: 2021, yearLabel: "2021-22", setBrand: "Panini Donruss", cardNumber: "165", parallel: "White", serialRun: 25, sport: "Basketball", ...raw });
    assert.equal(titleMatchesCard("2021-22 Panini Donruss Coby White /25", white), false);
  });
});

describe("a print run or a grade is not a card number", () => {
  const card: MatchCard = { playerName: "Daniel Carlson", year: 2022, yearLabel: "2022", setBrand: "Panini Prestige", cardNumber: "10", parallel: "Gold", serialRun: 10, sport: "Football", ...raw };
  it("\"/10\", \"3/10\" and \"PSA 10\" never stand in for #10", () => {
    for (const title of ["2022 Panini Prestige Daniel Carlson Gold /10", "2022 Panini Prestige Daniel Carlson Gold 3/10", "2022 Panini Prestige Daniel Carlson Gold 10/10", "2022 Panini Prestige Daniel Carlson Gold numbered to 10", "2022 Panini Prestige Daniel Carlson Gold 1 of 10 made", "2022 Panini Prestige Daniel Carlson Gold /10 Week 10", "2022 Panini Prestige Daniel Carlson Gold /10 Series 10"]) assert.equal(titleMatchesCard(title, card), false, title);
    const slab: MatchCard = { ...card, parallel: "Base", serialRun: null, conditionType: "graded", grade: "PSA 10" };
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson PSA 10", slab), false);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson PSA GEM MT 10", slab), false);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson PSA 10 Pop 10", slab), false);
    const nine: MatchCard = { ...slab, cardNumber: "9", grade: "PSA 9" };
    for (const title of ["2022 Panini Prestige Daniel Carlson PSA MINT 9", "2022 Panini Prestige Daniel Carlson PSA Mint 9 Pop 9"]) assert.equal(titleMatchesCard(title, nine), false, title);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson #9 PSA MINT 9", nine), true);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson #10 PSA 10", slab), true);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson 10 PSA 10", slab), true);
  });
  it("an auto grade, a subgrade, a draft pick or a jersey number never stands in either", () => {
    const at = (cardNumber: string, more: Partial<MatchCard>): MatchCard => ({ ...card, parallel: "Base", serialRun: null, cardNumber, ...more });
    const signed = at("10", { isAuto: true, conditionType: "graded", grade: "PSA 9" });
    for (const end of ["PSA 9 Auto 10", "PSA 9 10 Auto", "PSA/DNA 9 Auto Grade 10"]) assert.equal(titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, signed), false, end);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson #10 PSA 9 Auto 10", signed), true);
    const bgs = at("10", { conditionType: "graded", grade: "BGS 9.5" });
    for (const end of ["BGS 9.5 10 9.5 9.5 9", "BGS 9.5 (10, 9.5, 9.5, 9.5)"]) assert.equal(titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, bgs), false, end);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson #10 BGS 9.5 10 9.5 9.5 9", bgs), true);
    for (const end of ["#1 Overall Pick", "Number 1 Pick", "No 1 pick"]) assert.equal(titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, at("1", {})), false, end);
    for (const end of ["#10 Pick", "Pick 10", "Jersey 10", "Top 10"]) assert.equal(titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, at("10", {})), false, end);
    assert.equal(titleMatchesCard("2022 Panini Prestige Daniel Carlson #10 #1 Pick", at("10", {})), true);
  });
  it("nor does any other way sellers write them, and the real number beside a draft pick still counts", () => {
    const at = (cardNumber: string, more: Partial<MatchCard>): MatchCard => ({ ...card, parallel: "Base", serialRun: null, cardNumber, ...more });
    const says = (end: string, of: MatchCard) => titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, of);
    const signed = (cardNumber: string, grade: string) => at(cardNumber, { isAuto: true, conditionType: "graded", grade });
    for (const end of ["PSA 9 Autos 10", "PSA 9 with 10 Auto", "Auto 10 PSA 9", "PSA 9 Auto Graded 10", "PSA 9 Auto: 10", "PSA Mint 9 Auto Gem 10", "PSA 9 AUTO GRADED A 10", "PSA 9 Signature 10 Auto", "10 Auto PSA 9"]) assert.equal(says(end, signed("10", "PSA 9")), false, end);
    for (const end of ["BGS 9.5/10 Auto", "BGS 9.5 / 10 Auto", "BGS GEM MINT 9.5/10 Auto"]) assert.equal(says(end, signed("9", "BGS 9.5")), false, end);
    assert.equal(says("BGS Gem Mint 9.5 with 10 Auto", signed("10", "BGS 9.5")), false);
    assert.equal(says("#9 BGS 9.5/10 Auto", signed("9", "BGS 9.5")), true);
    const bgs = at("10", { conditionType: "graded", grade: "BGS 9.5" });
    for (const end of ["BGS 9.5 Subs 10 9.5 9.5 9", "BGS 9.5 w/ subs 10 9.5 9.5 9", "BGS 9.5 10 Centering", "BGS 9.5 10 surface", "BGS 9.5 one 10 sub", "BGS 9.5 with 10 sub"]) assert.equal(says(end, bgs), false, end);
    assert.equal(says("10 BGS 9.5", bgs), true);
    for (const end of ["#1 NFL Draft Pick", "Drafted #1", "Went #1", "#1 Selection", "#1 Prospect", "#1 Ranked", "#1 QB", "The #1 Kicker"]) assert.equal(says(end, at("1", {})), false, end);
    for (const end of ["Jersey #10", "Jersey Number 10", "Jersey No. 10", "#10 Jersey", "#10 Jersey Number", "No. 10 Jersey", "10 Jersey", "Top #10", "Pick #10"]) assert.equal(says(end, at("10", {})), false, end);
    for (const end of ["First Round Pick #10", "1st Overall Pick #10", "#1 Overall Pick #10", "Top Prospect #10", "#10 1st Round Pick", "#10 Raiders", "10 Raiders"]) assert.equal(says(end, at("10", {})), true, end);
    const williams: MatchCard = { ...at("301", {}), playerName: "Caleb Williams", year: 2024, yearLabel: "2024", setBrand: "Panini Prizm" };
    for (const title of ["2024 Panini Prizm Caleb Williams First Round Pick #301", "2024 Panini Prizm Caleb Williams 1st Overall Pick #301", "2024 Panini Prizm Caleb Williams #1 Overall Pick #301", "2024 Panini Prizm Caleb Williams RC First Pick 301", "2024 Panini Prizm Caleb Williams Top Draft Pick #301 Bears", "2024 Panini Prizm Caleb Williams #301 Overall #1 Pick", "2024 Panini Prizm #301 Draft Pick Caleb Williams"]) assert.equal(titleMatchesCard(title, williams), true, title);
    for (const end of ["Wearing #1", "Jersey Number Match #1", "#1 in the Draft", "#1 Draft", "1 TDs"]) assert.equal(titleMatchesCard(`2024 Panini Prizm Caleb Williams ${end}`, { ...williams, cardNumber: "1" }), false, end);
    const nine: MatchCard = { ...williams, cardNumber: "9", conditionType: "graded", grade: "PSA 9" };
    assert.equal(titleMatchesCard("2024 Panini Prizm Caleb Williams 9 - PSA", nine), false);
    assert.equal(titleMatchesCard("2024 Panini Prizm Caleb Williams No.9 PSA 9", nine), true);
    const griffey: MatchCard = { ...at("10", { conditionType: "graded", grade: "PSA 10" }), playerName: "Ken Griffey Jr.", year: 1989, yearLabel: "1989", setBrand: "Upper Deck", sport: "Baseball" };
    assert.equal(titleMatchesCard("1989 Upper Deck Ken Griffey Jr. 10 Graded PSA", griffey), false);
    assert.equal(says("PSA 9 Auto No 10", signed("10", "PSA 9")), false);
    for (const end of ["#12 Jersey Patch", "#12 Jersey Relic", "Patch Jersey #12"]) assert.equal(says(end, at("12", { isRelic: true })), true, end);
    for (const end of ["1st-Round Pick #45", "1st Rd Pick #45", "Lottery Pick #45", "#45 Prospect", "#45 Guard"]) assert.equal(says(end, at("45", {})), true, end);
    assert.equal(says("#4 Guard Rockets", at("4", {})), true);
    const mantle: MatchCard = { ...at("5", { conditionType: "graded", grade: "PSA 7" }), playerName: "Mickey Mantle", year: 1969, yearLabel: "1969", setBrand: "Topps", sport: "Baseball" };
    assert.equal(titleMatchesCard("PSA Topps Mickey Mantle 5 1969 PSA 7", mantle), true);
  });
  it("the card's own number beside a run still counts", () => {
    for (const title of ["2022 Panini Prestige Daniel Carlson #10 Gold /10", "2022 Panini Prestige Daniel Carlson 10 Gold 3/10", "2022 Panini Prestige Daniel Carlson Gold 10 /10"]) assert.equal(titleMatchesCard(title, card), true, title);
  });
  it("a signed card says so in any form", () => {
    for (const word of ["Auto", "Autos", "Autograph", "Autographs"]) assert.equal(titleMatchesCard(`2022 Panini Prestige Daniel Carlson #10 Gold /10 ${word}`, card), false, word);
  });
});
