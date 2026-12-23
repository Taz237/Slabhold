import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { doorEnterPick, doorTypedName, parseDoorQuery } from "@/lib/cards/add-door";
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
    assert.equal(door("1998 Score Marvin Harrison #12").enter?.name, "Marvin Harrison");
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

  it("leaves a plain name exactly as it was typed", () => {
    for (const name of [
      "VJ Edgecombe", "Ken Griffey Jr.", "Marvin Harrison Jr.", "Robert Griffin III", "Shai Gilgeous-Alexander", "Elly De La Cruz", "Chase Young", "Jordan Love", "Red Grange", "Rookie Davis",
      "Johnny Nobodyson", "Johnny Nobodyson Jr.", "LeBron James | Bronny James", "2016 Chicago Cubs", "1996 Bulls", "The #1 Pick", "Detroit Tigers®", "Save %", "J.R. Smith", "Silver King", "Leaf Johnson", "Hoops McGee", "Score Board", "Michael Jordan Smith",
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
