import { loadProductData } from "@/lib/cards/product-data";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { landingTimeline } from "@/lib/landing/timeline";
import { postItCaption } from "@/lib/social/post-it";
import { suggestedPlayer, type NamedCard } from "./name-fix";

/** The year and card # as the name prints them, so a test checks only what it changes. */
const printedOn = (name: string) => ({ yearLabel: name.slice(0, 7), cardNumber: /#\s?([^\s)]+)/.exec(name)?.[1] ?? "" });
const AS_SAVED: NamedCard = { setBrand: "Topps Finest", parallel: "Orange", serialRun: 25, yearLabel: "2025-26", cardNumber: "A-3" };
import { nameLooksWrong, nameSays } from "./name-print";
import { tidyName } from "./tidy-name";

const WHOLE_CARD = "2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25";

describe("tidyName", () => {
  it("drops the marks a photo read leaves behind", () => {
    assert.equal(tidyName("*signature Selections «%"), "signature Selections");
    assert.equal(tidyName("NIQUE CLIFFORD*"), "NIQUE CLIFFORD");
    assert.equal(tidyName("  Bobby   Witt Jr. "), "Bobby Witt Jr.");
  });

  it("never shows nothing for a card that has a name", () => {
    assert.equal(tidyName("«%"), "«%");
    assert.equal(tidyName(null), "");
  });

  it("leaves every player and every checklist name exactly as it is", () => {
    for (const { name } of SCAN_DIRECTORY) assert.equal(tidyName(name), name);
    const dir = join(process.cwd(), "lib/cards/data/checklists");
    const changed: string[] = [];
    for (const file of readdirSync(dir)) {
      const seen = JSON.stringify(JSON.parse(readFileSync(join(dir, file), "utf8")));
      for (const [, name] of seen.matchAll(/\["[^"\\]*","([^"\\]+)",-?\d+\]/g)) {
        if (tidyName(name) !== name.trim().replace(/\s+/g, " ") || nameLooksWrong(name)) changed.push(name);
      }
    }
    assert.deepEqual([...new Set(changed)].slice(0, 20), []);
  });
});

describe("a name with the whole card in it", () => {
  it("is spotted, and a real name with odd print is not", () => {
    assert.equal(nameLooksWrong(WHOLE_CARD), true);
    assert.equal(nameLooksWrong("*signature Selections «%"), true);
    for (const name of ["Shai Gilgeous-Alexander", "Tre' Harris", "Aaron Judge / Shohei Ohtani", "A.J. Brown", "Luka Dončić", "Detroit Tigers®", "Save %"]) assert.equal(nameLooksWrong(name), false, name);
  });

  it("offers the one player it spells out, and nobody when it names none or two", () => {
    assert.equal(suggestedPlayer(WHOLE_CARD, INDEXED_DIRECTORY, AS_SAVED), "VJ Edgecombe");
    assert.equal(suggestedPlayer("*signature Selections «%", INDEXED_DIRECTORY, AS_SAVED), null);
    assert.equal(suggestedPlayer("2024 Topps #5 Aaron Judge Shohei Ohtani", INDEXED_DIRECTORY, AS_SAVED), null);
    assert.equal(suggestedPlayer("Aaron Judge", INDEXED_DIRECTORY, AS_SAVED), null);
  });
});

describe("real names from the feed", () => {
  const offer = (name: string, setBrand: string, parallel: string, rest: Partial<NamedCard> = {}) => (assert.equal(nameLooksWrong(name), true, name), suggestedPlayer(name, INDEXED_DIRECTORY, { ...printedOn(name), setBrand, parallel, ...rest }));
  it("offers the player when everything else is card print", () => {
    for (const [name, set, parallel, rest] of [
      ["2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25", "Topps Finest", "Orange", { serialRun: 25 }],
      ["2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe (/49)", "Panini Donruss", "Jazz", { serialRun: 49 }],
      ["2025-26 Topps Chrome Update Series Basketball Clutch City Aqua Refractor #YQ-3 VJ Edgecombe Rookie Card (148/199)", "Topps Chrome Update", "Aqua Refractor", { serialRun: 199 }],
      ["2025–26 Topps x Bob Ross The Joy of Basketball – VJ Edgecombe RC (#66)", "Topps x Bob Ross The Joy of Basketball", "Base"],
      ["2025-26 Panini Court Kings Rookie Jersey Autographs #RJA-VJE VJ Edgecombe 85/99", "Panini Court Kings", "RPA", { serialRun: 99, isAuto: true, isRelic: true }],
      ["2025-26 Panini Noir Shadow Signatures VJ Edgecombe #SDS-VJ /35", "Panini - Noir Basketball", "Silver", { serialRun: 35, isAuto: true }],
    ] as [string, string, string, Partial<NamedCard>?][]) assert.equal(offer(name, set, parallel, rest), "VJ Edgecombe", name);
  });
  it("sends the owner to the editor when the parallel is wrong too: a rename alone would price another card", () => {
    assert.equal(offer("2025-26 Topps Finest Finishers #FI-10 VJ Edgecombe X-Fractor", "Topps Finest", "Base"), null);
    assert.equal(offer("2025-26 Topps Chrome Gold Refractor #12 VJ Edgecombe /50", "Topps Chrome", "Refractor"), null);
  });
});

describe("a name that says more than the card does", () => {
  const offer = (name: string, card: Partial<NamedCard> = {}) => suggestedPlayer(name, INDEXED_DIRECTORY, { ...printedOn(name), setBrand: "Panini Prizm", parallel: "Silver", ...card });
  it("opens the editor for another parallel, set, run, auto or patch", () => {
    for (const word of ["Hyper", "Neon", "Scope", "Camo", "Tiger", "Zebra", "Lazer", "Fast Break", "Rainbow", "Magenta", "Snakeskin", "Color Blast", "Kaboom", "Downtown", "Auto", "Patch", "Mosaic"]) assert.equal(offer(`2024 Prizm ${word} #3 Shohei Ohtani`), null, word);
    assert.equal(offer("2024 Bowman Chrome #3 Shohei Ohtani", { setBrand: "Topps", parallel: "Base" }), null);
    assert.equal(offer("2024 Prizm #3 Shohei Ohtani /25"), null);
    assert.equal(offer("2024 Prizm Silver #3 Shohei Ohtani"), "Shohei Ohtani");
  });
  it("opens the editor when the year or card # is saved wrong", () => {
    assert.equal(offer("2023 Prizm Silver #3 Shohei Ohtani", { yearLabel: "2024" }), null);
    assert.equal(offer("2024 Prizm Silver #3 Shohei Ohtani", { cardNumber: "5" }), null);
  });
  it("knows every parallel on our product lists", async () => {
    const common = /^(?:base|basketball|and|artist|ball|card|day|debut|drop|edition|electricity|first|football|hall|high|hoops|issue|jack|jersey|legends?|light|line|load|logos?|lx|marketing|mosaic|multi|name|national|nba|nfl|no|number|o|of|off|one|panini|pas\w*|preferred|premier|pride|prizm|rated|rc|rookies?|sapphire|season|series|set|stars?|stat|studio|suite|team|test|the|tip|to|topps|training|true|wnba|x|years?|\d+\w*)$/;
    const missed = new Set<string>();
    for (const product of await loadProductData()) for (const row of product.parallels) {
      const words = row.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ");
      if (!words.every((word) => common.test(word)) && offer(`2024 Prizm ${row.name} #3 Shohei Ohtani`, { parallel: "Base", setBrand: "Panini Prizm" })) missed.add(row.name);
    }
    assert.deepEqual([...missed], []);
  });
  it("never one of two people, even one we don't know", () => {
    for (const name of ["Mia Hamm", "Usain Bolt"]) assert.equal(offer(`2024 Leaf ${name} #3 Kobe Bryant`, { setBrand: "Leaf", parallel: "Base" }), null, name);
    assert.equal(offer("2024 Topps Schoendienst Bob Gibson #3", { setBrand: "Topps", parallel: "Base" }), null);
    assert.equal(offer("2024 Leaf Pele Kobe Bryant #3", { setBrand: "Leaf", parallel: "Base" }), null);
  });
  it("leaves clubs and dates alone", () => {
    for (const name of ["2024 50/50 Club", "2001 9/11"]) assert.equal(nameLooksWrong(name), false, name);
  });
});

describe("what the review caught", () => {
  it("never offers a father for his son, or one of two players", () => {
    for (const name of ["1997 Pacific Tony Gwynn Jr. #3", "2025 Prizm Patrick Mahomes Sr. #1", "2024 Leaf Kobe Bryant / Gigi Bryant #3", "2024 Leaf Kobe Bryant & Gigi Bryant #3", "2024 Leaf Kobe Bryant, Gigi Bryant #3", "2024 Leaf Kobe Bryant - Gigi Bryant #3", "2024 Leaf Kobe Bryant x Gigi Bryant #3", "2024 Leaf Kobe Bryant vs. Gigi Bryant #3", "2024 Leaf Kobe Bryant Gigi Bryant #3", "2024 Leaf Gigi Bryant Kobe Bryant #3", "2024 Leaf Gigi Bryant, Kobe Bryant #3", "1997 Pacific Tony Gwynn Junior #3", "1997 Pacific Tony Gwynn V #3", "2024 Leaf Kobe Bryant #3 Gigi Bryant /25", "2024 Leaf Gigi Bryant #3 Kobe Bryant /25", "2024 Prizm Kobe Bryant #8 & Shaq /10", "1997 Pacific #3 Tony Gwynn /50 Jr."]) assert.equal(suggestedPlayer(name, INDEXED_DIRECTORY, AS_SAVED), null, name);
  });
  it("leaves team and event names alone, and separators people typed", () => {
    for (const name of ["2016 Chicago Cubs", "1992 Dream Team", "Team USA / 1992", "LeBron James | Bronny James", "A·ja Wilson"]) {
      assert.equal(nameLooksWrong(name), false, name);
      assert.equal(tidyName(name), name);
    }
    assert.equal(tidyName("| VJ Edgecombe ·"), "VJ Edgecombe");
  });
  it("keeps a parallel that is also the player's name", () => {
    assert.match(postItCaption({ playerName: "Jalen Green", yearLabel: "2021-22", setBrand: "Panini Prizm", parallel: "Green" }), /Prizm Green to/);
  });
  it("wants and owners match on the saved name, so what everyone reads isn't changed on the way in", () => {
    for (const file of ["lib/social/cards.ts", "lib/public-catalog/query.ts", "lib/social/card-posts.ts"]) assert.doesNotMatch(readFileSync(file, "utf8"), /tidyName/);
  });
});

describe("the post caption", () => {
  it("says the season and the set once", () => {
    assert.equal(
      postItCaption({ playerName: "2025-26 Topps Finest VJ Edgecombe", yearLabel: "2025-26", setBrand: "Topps Finest", parallel: "Orange Refractor" }),
      "Added 2025-26 Topps Finest VJ Edgecombe Orange Refractor to the collection",
    );
    assert.equal(postItCaption({ playerName: "Kevin McGonigle*", yearLabel: "2026", setBrand: "Topps Update", parallel: "Gold" }), "Added Kevin McGonigle 2026 Topps Update Gold to the collection");
  });

  it("a player who shares a word with the set keeps the set", () => {
    assert.equal(nameSays("Ace Bailey", "Topps"), false);
    assert.equal(postItCaption({ playerName: "Travis Hunter", yearLabel: "2025", setBrand: "Hunter Series", parallel: "Base" }), "Added Travis Hunter 2025 Hunter Series to the collection");
  });
});

describe("the homepage", () => {
  const saved = process.env.NEXT_PUBLIC_SUPABASE_URL;
  before(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.supabase.co";
  });
  after(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = saved;
  });
  const PHOTO = "https://fixture.supabase.co/storage/v1/object/public/card-photos/u/c.jpg";
  const post = (id: string, content: string, cardId: string | null, created_at: string) => ({ id, user_id: `u-${id}`, content, image_url: cardId ? null : PHOTO, card: cardId ? { id: cardId } : null, created_at });
  const profile = (id: string) => ({ id: `u-${id}`, username: `fixture_${id}`, display_name: `Fixture ${id}`, avatar_url: null });
  const card = (id: string, player: string) => ({ id, player, year: 2025, year_label: "2025", set: "Topps", image_url: PHOTO });

  it("skips app-written posts with a broken name, and keeps what people typed", () => {
    const out = landingTimeline(
      [
        post("a", `Added ${WHOLE_CARD} 2025-26 Topps Finest Orange Refractor to the collection`, "aaaaaaaa-1", "2026-12-05"),
        post("b", "Just added my 2025 Panini Prizm Gold *signature Selections «%", "aaaaaaaa-2", "2026-12-04"),
        post("c", "Added two 1989 Griffeys and one more 1989 Upper Deck *love it*", null, "2026-12-03"),
        post("d", "Added Fixture Player 2025 Topps to the collection", "aaaaaaaa-3", "2026-12-02"),
      ],
      ["a", "b", "c", "d"].map(profile),
      [card("aaaaaaaa-1", WHOLE_CARD), card("aaaaaaaa-2", "*signature Selections «%"), card("aaaaaaaa-3", "Fixture Player")],
    );
    assert.deepEqual(out.map((item) => item.id), ["c", "d"]);
  });
});
