import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTeamName, parseChecklistLine, sectionsFromChecklistPage } from "./checklist-import";

/**
 * Some checklist pages (2014 Topps Chrome, Bowman Chrome, Stadium Club) print "1 Mike Trout Angels"
 * with no dash, and 2014 Allen & Ginter prints "1 Roger Maris, New York Yankees". The team is split
 * off only when it is a team we know by name. Shop-link text stuck to a team is never part of it.
 */

test("no dash: a known team at the end of the line is the team, not part of the name", () => {
  assert.deepEqual(parseChecklistLine("2 Alex Gordon Kansas City Royals"), { number: "2", player: "Alex Gordon", team: "Kansas City Royals" });
  assert.deepEqual(parseChecklistLine("3 Enny Romero Tampa Bay Rays RC"), { number: "3", player: "Enny Romero", team: "Tampa Bay Rays" });
  assert.deepEqual(parseChecklistLine("1 Ken Griffey Jr. Seattle Mariners"), { number: "1", player: "Ken Griffey Jr.", team: "Seattle Mariners" });
  assert.deepEqual(parseChecklistLine("BCP71 Michael Ohlman Baltimore Orioles"), { number: "BCP71", player: "Michael Ohlman", team: "Baltimore Orioles" });
  assert.deepEqual(parseChecklistLine("181 C.J. Cron Angels Rookie"), { number: "181", player: "C.J. Cron", team: "Angels" });
});

test("no dash: the team's short and older names the pages use", () => {
  assert.deepEqual(parseChecklistLine("1 Mike Trout Angels"), { number: "1", player: "Mike Trout", team: "Angels" });
  assert.deepEqual(parseChecklistLine("18 Corey Kluber Cleveland Indians"), { number: "18", player: "Corey Kluber", team: "Cleveland Indians" });
  assert.deepEqual(parseChecklistLine("42 Jackie Robinson Brooklyn Dodgers"), { number: "42", player: "Jackie Robinson", team: "Brooklyn Dodgers" });
  assert.deepEqual(parseChecklistLine("44 Hank Aaron Milwaukee Braves"), { number: "44", player: "Hank Aaron", team: "Milwaukee Braves" });
  assert.deepEqual(parseChecklistLine("8 Yoenis Cespedes Oakland Athletics"), { number: "8", player: "Yoenis Cespedes", team: "Oakland Athletics" });
});

test("a comma before a known team splits player and team", () => {
  assert.deepEqual(parseChecklistLine("1 Roger Maris, New York Yankees"), { number: "1", player: "Roger Maris", team: "New York Yankees" });
  assert.deepEqual(parseChecklistLine("3 Matt Davidson, Chicago White Sox RC"), { number: "3", player: "Matt Davidson", team: "Chicago White Sox" });
  assert.deepEqual(parseChecklistLine("7 Hector Santiago, Angels"), { number: "7", player: "Hector Santiago", team: "Angels" });
});

test("a comma before anything that is not a known team is still nobody (two players, a job, a typo)", () => {
  assert.equal(parseChecklistLine("DA-TP Mike Trout, Albert Pujols"), null);
  assert.equal(parseChecklistLine("22 Michael Eisner, Businessman"), null);
  assert.equal(parseChecklistLine("37 Wil Myers Tampa, Bay Rays"), null);
});

test("unchanged: a dash line, a name with no team, and a team with nobody", () => {
  assert.deepEqual(parseChecklistLine("339 C.J. Stroud - Houston Texans RC"), { number: "339", player: "C.J. Stroud", team: "Houston Texans" });
  assert.deepEqual(parseChecklistLine("12 Shohei Ohtani"), { number: "12", player: "Shohei Ohtani", team: "" });
  assert.deepEqual(parseChecklistLine("46 John L. Sullivan"), { number: "46", player: "John L. Sullivan", team: "" });
  assert.equal(parseChecklistLine("5 New York Yankees"), null);
});

test("shop-link text after the team is dropped", () => {
  assert.deepEqual(parseChecklistLine("158 Zion Williamson - Pelicans - Buy eBay"), { number: "158", player: "Zion Williamson", team: "Pelicans" });
  assert.deepEqual(parseChecklistLine("209 Zion Williamson - Pelicans - Buy on eBay RC"), { number: "209", player: "Zion Williamson", team: "Pelicans" });
  assert.deepEqual(parseChecklistLine("169 Aaron Judge - New York Yankees : Shop eBay"), { number: "169", player: "Aaron Judge", team: "New York Yankees" });
  assert.deepEqual(parseChecklistLine("RA-AJ Aaron Judge - New York Yankees: Shop eBay"), { number: "RA-AJ", player: "Aaron Judge", team: "New York Yankees" });
  assert.deepEqual(parseChecklistLine("26 Victor Wembanyama - Spurs Buy on eBay"), { number: "26", player: "Victor Wembanyama", team: "Spurs" });
  assert.deepEqual(parseChecklistLine("2 Victor Wembanyama - Buy on eBay"), { number: "2", player: "Victor Wembanyama", team: "" });
});

test("cleanTeamName: only the shop-link text goes; a real name is untouched (Adebayo has 'ebay' in it)", () => {
  assert.equal(cleanTeamName("Pelicans - Buy on eBay"), "Pelicans");
  assert.equal(cleanTeamName("Edmonton Oilers : Shop eBay"), "Edmonton Oilers");
  assert.equal(cleanTeamName("Spurs Buy on eBay"), "Spurs");
  assert.equal(cleanTeamName("Buy on eBay"), "");
  assert.equal(cleanTeamName("Miami Heat"), "Miami Heat");
  assert.equal(cleanTeamName("Bam Adebayo"), "Bam Adebayo");
});

test("a page of no-dash lines loads every card with its player and team", () => {
  const html = `<h3 class="hot-title">Base Set Checklist</h3><div class="tablechecklist">1 Mike Trout Angels<br />2 Alex Gordon Kansas City Royals<br />3 Enny Romero Tampa Bay Rays RC<br />10 Masahiro Tanaka New York Yankees RC</div>`;
  assert.deepEqual(sectionsFromChecklistPage(html), [
    {
      name: "Base",
      cards: [
        { number: "1", player: "Mike Trout", team: "Angels" },
        { number: "2", player: "Alex Gordon", team: "Kansas City Royals" },
        { number: "3", player: "Enny Romero", team: "Tampa Bay Rays" },
        { number: "10", player: "Masahiro Tanaka", team: "New York Yankees" },
      ],
    },
  ]);
});
