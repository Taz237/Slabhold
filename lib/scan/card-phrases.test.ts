import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY as DIRECTORY } from "@/lib/players/scan-directory";
import { normInterest } from "@/lib/social/follow-rank";
import { CARD_PHRASE_WORDS, CARD_PHRASES, OTHER_TEAM_WORDS, otherSportLine, weightClassLine } from "./card-phrases";
import { readRawCardText, readsAsNameLine } from "./raw-text";

const front = (lines: string[]) => readRawCardText(lines, DIRECTORY, { side: "front" });

describe("words a card prints that are never the player", () => {
  it("knows a weight class, however it is printed", () => {
    for (const line of ["LIGHT HEAVYWEIGHT", "WOMEN'S BANTAMWEIGHT", "Women’s Strawweight", "HEAVYWEIGHT CHAMPION", "WELTER WEIGHT", "FLYWEIGHT"]) assert.ok(weightClassLine(line), line);
    for (const line of ["JON JONES", "WEIGHT: 205 LBS", "LIGHT", "RICKY STEAMBOAT", "HEAVY LUMBER"]) assert.ok(!weightClassLine(line), line);
  });

  it("no player on our list is ruled out by a card word", () => {
    const listed = new Set(DIRECTORY.map((player) => normInterest(player.name)));
    for (const phrase of CARD_PHRASES) assert.ok(!listed.has(phrase), phrase);
    const words = [...CARD_PHRASE_WORDS, ...OTHER_TEAM_WORDS];
    assert.ok(words.length > 400);
    // Even when a new player on the list has one of the words, his name still reads.
    const roster = [{ ...DIRECTORY[0], name: "Marcus Voltage", compact: "marcusvoltage" }];
    assert.ok(readsAsNameLine("MARCUS VOLTAGE", roster));
    assert.ok(!readsAsNameLine("HIGH VOLTAGE", DIRECTORY));
  });

  it("a line that starts like a name wins, unless the team backs the other one", () => {
    for (const lines of [["COLE TESTERWICK", "CHICAGO CUBS", "VELVET QUAZAR"], ["VELVET QUAZAR", "COLE TESTERWICK"]]) {
      assert.equal(front(lines).printedName, "Cole Testerwick", lines.join(" / "));
    }
    assert.equal(front(["CHICAGO CUBS", "VELVET QUAZAR", "COLE TESTERWICK"]).printedName, "");
    // Somebody on our list needs no backing.
    assert.equal(front(["CHICAGO CUBS", "VELVET QUAZAR", "CY YOUNG"]).printedName, "Cy Young");
  });

  it("knows another sport's card by its mark, never by a word in a bio", () => {
    for (const line of ["UFC", "2022 PANINI - SELECT UFC", "LIGHT HEAVYWEIGHT", "2024-25 PANINI - SELECT SOCCER", "SOCCER"]) assert.ok(otherSportLine(line), line);
    for (const line of ["He played soccer and golf in high school", "SELECT", "GOLDEN TATE", "ENJOYS GOLF AND SOCCER", "PLAYED SOCCER AS A KID", "MLS"]) assert.ok(!otherSportLine(line), line);
  });

  it("the team still backs a name with an insert's name between them", () => {
    assert.equal(front(["CHICAGO CUBS", "NIGHT MOVES", "COLE TESTERWICK"]).printedNameAnchored, true);
    assert.equal(front(["CHICAGO CUBS", "a bio line", "COLE TESTERWICK"]).printedNameAnchored, false);
  });

  it("a code is never a name", () => {
    for (const line of ["No. GJ-CW", "SMA-PG", "NO . PPR-JM"]) assert.ok(!readsAsNameLine(line, DIRECTORY), line);
  });

  it("a team is never an insert's name, whatever its words", () => {
    for (const line of ["KANSAS CITY CHIEFS", "OKLAHOMA CITY THUNDER", "TAMPA BAY LIGHTNING", "SAN DIEGO"]) assert.equal(front([line]).phrases, undefined, line);
    assert.deepEqual(front(["OKLAHOMA CITY THUNDER", "NIGHT MOVES"]).phrases, ["NIGHT MOVES"]);
  });

  it("two lines that could each be a name, neither starting like one: open", () => {
    const read = front(["VELVET QUAZAR", "ZORBLAT KIMMEN"]);
    assert.deepEqual([read.printedName, read.nameUnclear], ["", true]);
  });

  it("an insert's name with no player read says so, so the card still shows with the player open", () => {
    const read = front(["TOPPS CHROME", "NIGHT MOVES"]);
    assert.deepEqual([read.printedName, read.nameUnclear], ["", true]);
    assert.equal(front(["TOPPS CHROME", "COLE TESTERWICK"]).nameUnclear, undefined);
  });
});
