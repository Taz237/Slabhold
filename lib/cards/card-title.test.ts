import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { doorEnterPick, doorTypedName, parseDoorQuery } from "@/lib/cards/add-door";
import { namesWithoutTitles, readCardTitle } from "@/lib/cards/card-title";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";

/** What the door saves on Enter, and what its "Use ..." row would save. */
function door(query: string) {
  const parsed = parseDoorQuery(query, INDEXED_DIRECTORY);
  return { parsed, enter: doorEnterPick(query, parsed), use: doorTypedName(query, parsed), rows: parsed.players.map((hit) => hit.name), fields: parsed.title?.fields ?? {} };
}

describe("a whole card title in the Add search box", () => {
  it("saves the player, never the title", () => {
    for (const [title, player] of [
      ["2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe (/49)", "VJ Edgecombe"],
      ["2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25", "VJ Edgecombe"],
      ["2025-26 Topps Chrome Update VJ Edgecombe Aqua Refractor /199 #USC-12", "VJ Edgecombe"],
      ["2025-26 Topps Chrome Clutch City #YQ-3 VJ Edgecombe Orange Geometric /25", "VJ Edgecombe"],
      ["2024 Topps Chrome Brandon Miller Red Geometric Refractor (#61)", "Brandon Miller"],
      ["Jalen Hurts 2020 Panini Select Rookie Signatures #RSM-JHU", "Jalen Hurts"],
      ["2023 Panini Prizm Football C.J. Stroud Silver Prizm RC #339 PSA 10 GEM MINT", "CJ Stroud"],
      ["2023 PRIZM CJ STROUD #339 SILVER ROOKIE TEXANS", "CJ Stroud"],
      ["2024-25 Prizm Luka Dončić #1", "Luka Doncic"],
    ]) {
      const got = door(title);
      assert.equal(got.enter?.name.normalize("NFD").replace(/\p{M}/gu, ""), player, title);
      assert.equal(got.use, "", `no row offers the whole title: ${title}`);
      assert.equal(got.rows.length, 1, title);
    }
  });

  it("keeps suffixes, hyphens, apostrophes and long names whole", () => {
    for (const [title, player] of [
      ["2024 Panini Prizm Marvin Harrison Jr. Silver #301", "Marvin Harrison Jr."],
      ["1989 Upper Deck Ken Griffey, Jr. #1 RC", "Ken Griffey Jr."],
      ["2023-24 Panini Prizm Shai Gilgeous-Alexander Silver #22", "Shai Gilgeous-Alexander"],
      ["2023-24 Prizm Shai Gilgeous Alexander #22", "Shai Gilgeous-Alexander"],
      ["2021 Donruss Optic Ja'Marr Chase Holo #211", "Ja'Marr Chase"],
      ["2021 Donruss Optic JaMarr Chase Holo #211", "Ja'Marr Chase"],
      ["2023 Topps Chrome Elly De La Cruz #150", "Elly De La Cruz"],
    ]) {
      const got = door(title);
      assert.equal(got.enter?.name, player, title);
      assert.equal(got.use, "", title);
    }
  });

  it("never gives a father's card to the son, or the other way round", () => {
    // Both on our list and no "Jr." printed: both rows, and nobody goes in on Enter.
    for (const [title, names] of [
      ["2024 Panini Prizm Marvin Harrison Cardinals RC #301", ["Marvin Harrison", "Marvin Harrison Jr."]],
      ["2023 Topps Chrome Vladimir Guerrero #12", ["Vladimir Guerrero", "Vladimir Guerrero Jr."]],
    ] as const) {
      const got = door(title);
      assert.deepEqual(got.rows, [...names], title);
      assert.equal(got.enter, null, title);
    }
    // These aren't on our list, their sons or namesakes are. The name comes back as the title prints it, to tap.
    for (const [title, name] of [
      ["1978 Topps Ken Griffey #80", "Ken Griffey"],
      ["1975 Topps Ken Griffey Sr. #284", "Ken Griffey Sr."],
      ["2024 Panini Prizm Josh Allen III #12", "Josh Allen III"],
    ]) {
      const got = door(title);
      assert.equal(got.enter, null, title);
      assert.equal(got.use, name, title);
      assert.deepEqual(got.rows, [], title);
    }
  });

  it("offers a player we don't list by the words left over, and asks when those aren't clear", () => {
    assert.equal(door("2025-26 Topps Chrome Johnny Nobodyson #12").use, "Johnny Nobodyson");
    assert.equal(door("2025-26 Topps Chrome Johnny Nobodyson-Smith Jr. #12 /25").use, "Johnny Nobodyson-Smith Jr.");
    // No maker in the title, a player we don't list.
    for (const [title, name] of [["2025-26 Hoops Johnny Nobodyson #12", "Johnny Nobodyson"], ["2023 1st Bowman Johnny Nobodyson #BP-12", "Johnny Nobodyson"], ["2022 Select FIFA Lionel Messi #12", "Lionel Messi"], ["1990 Score Johnny Nobodyson #12", "Johnny Nobodyson"], ["2023 National Treasures Johnny Nobodyson #12", "Johnny Nobodyson"], ["2025-26 Select Johnny Nobodyson Silver #12", ""]]) {
      const got = door(title);
      assert.deepEqual([got.use, got.enter], [name, null], title);
    }
    for (const title of ["2025-26 Topps Chrome Youthquake #YQ-3 /25", "2025-26 Topps Chrome Rockstar #12 Johnny Nobodyson /25", "2025 Topps Chrome Jean Luc Black #12 /25", "Jamesy Cookson resurgence Gold Auto /15", "2025-26 Topps Chrome #12 /25"]) {
      const got = door(title);
      assert.equal(got.use, "", title);
      assert.equal(got.enter, null, title);
      assert.ok(got.parsed.title, "the screen can say why");
    }
  });

  it("picks nobody when the title names two players or a longer name", () => {
    const two = door("2023-24 Panini Prizm LeBron James / Stephen Curry Dual Signatures #DS-1 /25");
    assert.deepEqual([...two.rows].sort(), ["LeBron James", "Stephen Curry"]);
    assert.equal(two.enter, null);
    const longer = door("2025 Bowman Chrome Juan Soto Villanova #BCP-12 /25");
    assert.equal(longer.enter, null, "Juan Soto Villanova may be someone else");
    assert.equal(longer.use, "");
  });

  it("doesn't let a tribute, a repeat or a last name that reads like print confuse it", () => {
    assert.equal(door("2024 Topps Johnny Nobodyson - Derek Jeter Tribute #12 /25").enter, null);
    const twice = door("2023 Prizm CJ Stroud #339 RC CJ Stroud Texans PSA 10");
    assert.deepEqual([twice.rows, twice.enter?.name], [["CJ Stroud"], "CJ Stroud"]);
    assert.equal(door("1970 Topps Billyray Raye Short #5").use, "");
    assert.equal(door("2022 Panini Prizm World Cup Lionel Messi #7").use, "Lionel Messi");
    assert.equal(door("2022 Panini Prizm UFC Jon Jonesy #12").use, "Jon Jonesy");
    assert.equal(door("2025 Topps Chrome Baseball Johnny Nobodyson #12").parsed.title?.sport, "Baseball");
    // The player list didn't load: no guess from half the words.
    assert.equal(readCardTitle("2023 Prizm CJ Stroud Texans #339", [])?.typed, "");
  });

  it("shows old titles saved as names as their player, or not at all", () => {
    const names = ["2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe (/49)", "VJ Edgecombe", "Johnny Nobodyson", "2025-26 Topps Chrome Youthquake #YQ-3 /25"].map((name) => ({ name }));
    assert.deepEqual(namesWithoutTitles(names, INDEXED_DIRECTORY).map((item) => item.name), ["VJ Edgecombe", "Johnny Nobodyson"]);
  });

  it("leaves a plain name exactly as it was typed", () => {
    for (const name of [
      "VJ Edgecombe", "Ken Griffey Jr.", "Marvin Harrison Jr.", "Robert Griffin III", "Shai Gilgeous-Alexander", "Elly De La Cruz", "Chase Young", "Jordan Love", "Red Grange", "Rookie Davis",
      "Johnny Nobodyson", "Johnny Nobodyson Jr.", "LeBron James | Bronny James", "2016 Chicago Cubs", "1996 Bulls", "The #1 Pick", "Detroit Tigers®", "Save %", "J.R. Smith", "Silver King", "Leaf Johnson", "Hoops McGee", "Score Board", "Michael Jordan Smith", "Alex Bowman", "Alex Bowman #48", "Alex Bowman 2024", "Josh Bowman #12", "1927 Yankees #1", "Ryan Leaf", "1992 Dream Team", "Luka Doncic (Mavs)",
    ]) {
      const got = door(name);
      assert.equal(got.parsed.title, null, name);
      assert.ok(got.enter?.name === name || got.rows.includes(name), name);
      if (!got.rows.includes(name)) assert.equal(got.use, name);
    }
    assert.deepEqual(door("Malik Nabers Kaboom").enter, { name: "Malik Nabers", sport: "Football", insert: "Kaboom" });
    assert.equal(door("Victor Wemb").enter?.name, "Victor Wembanyama");
  });

  it("fills only the details the title states plainly", () => {
    assert.deepEqual(door("2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe (/49)").fields, { yearLabel: "2025-26", setBrand: "Panini Donruss", cardNumber: "4", serialRun: "49" });
    assert.deepEqual(door("2023 Panini Prizm Football C.J. Stroud Silver Prizm RC #339 PSA 10").fields, { yearLabel: "2023", setBrand: "Panini Prizm", cardNumber: "339", parallel: "Silver" });
    assert.deepEqual(door("2025-26 Topps Chrome Update VJ Edgecombe #USC-12 148/199").fields, { yearLabel: "2025-26", setBrand: "Topps Chrome Update", cardNumber: "USC-12", serialRun: "199" });
  });

  it("leaves out anything that could be read two ways", () => {
    const has = (title: string, field: string) => field in door(title).fields;
    // One year on a basketball card is half a season.
    assert.equal(has("2025 Topps Chrome VJ Edgecombe #12", "yearLabel"), false);
    // A longer set name than we know, or a flagship with many sets under it.
    for (const title of [
      "2025-26 Topps Chrome Sonic VJ Edgecombe #12", "2025-26 Topps Chrome Black VJ Edgecombe #12", "2025-26 Topps VJ Edgecombe #12", "2025-26 Panini Prizm Basketball Draft Picks VJ Edgecombe #12",
      "2025 Panini Prizm Black Cam Ward #12", "2025-26 Bowman Chrome VJ Edgecombe #BCP-12", "2025-26 Topps Chrome VJ Edgecombe Panini Prizm #12",
    ]) assert.equal(has(title, "setBrand"), false, title);
    // Two numbers, a cert number, a "#'d" and a grade are not the card number or the run.
    assert.equal(has("2025-26 Topps Chrome VJ Edgecombe #12 #14", "cardNumber"), false);
    assert.equal(has("2025-26 Topps Chrome VJ Edgecombe PSA 10 #84512377", "cardNumber"), false);
    assert.deepEqual(door("2025-26 Topps Chrome VJ Edgecombe #'d /25").fields, { yearLabel: "2025-26", setBrand: "Topps Chrome", serialRun: "25" });
    assert.equal(has("2025-26 Topps Chrome VJ Edgecombe #12 BGS 9.5/10", "serialRun"), false);
    assert.equal(has("2025-26 Topps Chrome VJ Edgecombe #12 /25 /50", "serialRun"), false);
    for (const title of ["2024 Topps Now Shohei Ohtani 50/50 Club #OS-50", "2023 Topps Ronald Acuna Jr. 40/70", "2024 Panini Prizm Josh Allen #12 Condition 10/10", "2024 Panini Prizm Josh Allen #12 sold 11/24", "2024 Panini Prizm Josh Allen #12 Lot 2/3", "2024 Panini Prizm Josh Allen POP 1/5 #12"]) assert.equal(has(title, "serialRun"), false, title);
    assert.equal(door("2024 Panini Prizm Josh Allen #12 /1,000").fields.serialRun, "1000");
    assert.equal(door("2024 Select Josh Allen Club /25 #12").fields.serialRun, "25");
    assert.equal(door("Shohei Ohtani 50/50").enter?.name, "Shohei Ohtani");
    assert.deepEqual([door("2024 Topps Chrome Paul Skenes Pirates RC #339 /199").fields.cardNumber, door("2024 Topps Chrome Paul Skenes 1/1").fields.serialRun], ["339", "1"]);
    // A draft pick or a jersey is the player's number.
    for (const title of ["2025 Panini Prizm Cam Ward #1 Overall Pick", "2024 Panini Prizm Josh Allen Buffalo #17 jersey"]) assert.equal(has(title, "cardNumber"), false, title);
    for (const title of ["2025 Panini Prizm - Black Cam Ward #12", "2025 Panini Prizm Cam Ward Black #12", "2024 Panini Prizm Caitlin Clark #12", "2024 Panini Prizm Angel Reese RC #12", "2023-24 Hoops LaMelo Ball Premium Stock #12", "2024 Donruss Josh Allen Clearly #12", "2022 Panini Prizm World Cup Lionel Messi #7"]) {
      assert.equal(has(title, "setBrand"), false, title);
    }
    // A parallel only when the words left over are one on that set's own list.
    assert.equal(has("2025-26 Topps Chrome VJ Edgecombe Orange Whatever #12", "parallel"), false);
  });

  it("reads Kaboom inside a title as the insert", () => {
    const got = door("2023 Panini Donruss Downtown Justin Fields #DT-5 Bears");
    assert.equal(got.enter?.name, "Justin Fields");
    assert.equal(got.enter?.insert, "Downtown");
  });

  it("never touches any name on our list, and never reads one player's title as another", () => {
    const wrong: string[] = [];
    for (const player of INDEXED_DIRECTORY) {
      if (door(player.name).parsed.title) wrong.push(player.name);
      const title = `2024 Panini Prizm ${player.name} Silver Prizm #12 /25`;
      const got = door(title);
      if (got.use || got.enter && got.enter.name !== player.name) wrong.push(`${title}: ${got.use || got.enter?.name}`);
    }
    assert.deepEqual(wrong.slice(0, 20), []);
  });
});
