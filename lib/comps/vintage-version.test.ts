import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { titleMatchesCard, type MatchCard } from "./match";

/**
 * Fix 4 (docs/pricing-deep-dive.md): old cards printed again as their own version. Tiffany,
 * Glossy, O-Pee-Chee, Traded and Update share the photo and often the number, but sell for very
 * different prices. A regular card keeps only regular sales; a version keeps only its own.
 * The titles are modeled on how sellers word these cards, not copied from real listings.
 */

const strawberry: MatchCard = {
  playerName: "Darryl Strawberry",
  year: 1987,
  yearLabel: "1987",
  setBrand: "Topps",
  cardNumber: "460",
  noNumber: false,
  parallel: "Base",
  conditionType: "graded",
  grade: "PSA 8",
};

const keeps = (card: MatchCard, title: string) =>
  it(`keeps "${title}"`, () => assert.equal(titleMatchesCard(title, card), true));
const drops = (card: MatchCard, title: string) =>
  it(`drops "${title}"`, () => assert.equal(titleMatchesCard(title, card), false));

describe("a regular 1987 Topps card keeps only regular sales", () => {
  keeps(strawberry, "1987 Topps Darryl Strawberry #460 PSA 8 NM-MT New York Mets");
  keeps(strawberry, "1987 Topps #460 Darryl Strawberry Mets PSA 8");

  // Tiffany
  drops(strawberry, "1987 Topps Tiffany Darryl Strawberry #460 PSA 8 NM-MT");
  drops(strawberry, "1987 Topps Darryl Strawberry #460 TIFFANY PSA 8 Mets");
  // Glossy
  drops(strawberry, "1987 Topps Glossy Send-In Darryl Strawberry #460 PSA 8");
  drops(strawberry, "1987 Topps Glossy Darryl Strawberry #460 PSA 8");
  // O-Pee-Chee, however it is spelled
  drops(strawberry, "1987 Topps O-Pee-Chee Darryl Strawberry #460 PSA 8");
  drops(strawberry, "1987 Topps O Pee Chee Darryl Strawberry #460 PSA 8");
  drops(strawberry, "1987 Topps OPC Darryl Strawberry #460 PSA 8");
  // Traded
  drops(strawberry, "1987 Topps Traded Darryl Strawberry #460 PSA 8");
  drops(strawberry, "1987 Topps Rookies & Traded Darryl Strawberry #460 PSA 8");
  // Update
  drops(strawberry, "1987 Topps Update Darryl Strawberry #460 PSA 8");
});

describe("words that only look like a version", () => {
  // "Update" in the seller's own sentence is not the Update set.
  keeps(strawberry, "1987 Topps Darryl Strawberry #460 PSA 8 - will update with more photos");
  keeps(strawberry, "1987 Topps Darryl Strawberry #460 PSA 8 see pics for update on cert");

  // A player named Tiffany is not the Tiffany version.
  const hayes: MatchCard = {
    playerName: "Tiffany Hayes",
    year: 2020,
    yearLabel: "2020",
    setBrand: "Prizm",
    cardNumber: "45",
    noNumber: false,
    parallel: "Base",
    conditionType: "graded",
    grade: "PSA 10",
    sport: "WNBA",
  };
  keeps(hayes, "2020 Panini Prizm WNBA Tiffany Hayes #45 Atlanta Dream PSA 10");
});

describe("Topps vs O-Pee-Chee", () => {
  const opc: MatchCard = { ...strawberry, setBrand: "O-Pee-Chee" };
  keeps(opc, "1987 O-Pee-Chee Darryl Strawberry #460 PSA 8");
  keeps(opc, "1987 OPC Darryl Strawberry #460 PSA 8 Mets");
  keeps(opc, "1987 O Pee Chee Darryl Strawberry #460 PSA 8");
  drops(opc, "1987 Topps Darryl Strawberry #460 PSA 8");
  drops(opc, "1987 Topps Tiffany Darryl Strawberry #460 PSA 8");
});

describe("base vs Traded", () => {
  const maddux: MatchCard = { ...strawberry, playerName: "Greg Maddux", cardNumber: "70T", grade: "PSA 9" };
  const traded: MatchCard = { ...maddux, setBrand: "Topps Traded" };
  keeps(traded, "1987 Topps Traded Greg Maddux #70T RC PSA 9");
  drops(traded, "1987 Topps Traded Tiffany Greg Maddux #70T RC PSA 9");

  const tradedTiffany: MatchCard = { ...traded, parallel: "Tiffany" };
  keeps(tradedTiffany, "1987 Topps Traded Tiffany Greg Maddux #70T RC PSA 9");
  drops(tradedTiffany, "1987 Topps Traded Greg Maddux #70T RC PSA 9");
});

describe("base vs Update", () => {
  const fleer: MatchCard = { ...strawberry, setBrand: "Fleer", cardNumber: "23" };
  keeps(fleer, "1987 Fleer Darryl Strawberry #23 PSA 8 Mets");
  drops(fleer, "1987 Fleer Update Darryl Strawberry #23 PSA 8");
  drops(fleer, "1987 Fleer Glossy Darryl Strawberry #23 PSA 8");

  const update: MatchCard = { ...fleer, setBrand: "Fleer Update" };
  keeps(update, "1987 Fleer Update Darryl Strawberry #23 PSA 8");
  drops(update, "1987 Fleer Update Glossy Darryl Strawberry #23 PSA 8");

  const glossy: MatchCard = { ...fleer, parallel: "Glossy" };
  keeps(glossy, "1987 Fleer Glossy Darryl Strawberry #23 PSA 8");
  drops(glossy, "1987 Fleer Darryl Strawberry #23 PSA 8");
});

describe("a Tiffany card keeps only Tiffany sales", () => {
  for (const tiffany of [
    { ...strawberry, parallel: "Tiffany" },
    { ...strawberry, setBrand: "Topps Tiffany" },
  ] as MatchCard[]) {
    const label = `${tiffany.setBrand} / ${tiffany.parallel}`;
    describe(label, () => {
      keeps(tiffany, "1987 Topps Tiffany Darryl Strawberry #460 PSA 8 NM-MT");
      keeps(tiffany, "1987 Topps Darryl Strawberry #460 Tiffany PSA 8");
      drops(tiffany, "1987 Topps Darryl Strawberry #460 PSA 8 NM-MT New York Mets");
      drops(tiffany, "1987 Topps Glossy Darryl Strawberry #460 PSA 8");
      drops(tiffany, "1987 O-Pee-Chee Darryl Strawberry #460 PSA 8");
      drops(tiffany, "1987 Topps Traded Tiffany Darryl Strawberry #460 PSA 8");
    });
  }
});
