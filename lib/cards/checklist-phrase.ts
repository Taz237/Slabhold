import { setMatchPhrase } from "@/lib/comps/card-text";

/**
 * One spelling per product, for the checklist store and the scanner. Kept out of product-data.ts
 * (which every Add card screen loads) so it only ships with the scanner's own code.
 */

/** Product names that differ from the store's spelling of the same set. Keys are tidied phrases. */
const PHRASE_ALIASES: Record<string, string> = {
  optic: "donruss optic",
  "nba hoops": "hoops",
  "topps nba hoops": "hoops",
  "topps hoops": "hoops",
  "bowman best": "bowmans best",
  "stadium club": "topps stadium club",
  "allen and ginter": "topps allen and ginter",
  "allen ginter": "topps allen and ginter",
  "topps allen ginter": "topps allen and ginter",
  "cosmic chrome": "topps cosmic chrome",
  "prizm draft picks collegiate": "prizm draft picks",
  opc: "o pee chee",
  "topps bob ross": "topps x bob ross",
  "topps x bob ross the joy of basketball": "topps x bob ross",
  // The card prints "Immaculate Collection"; the store and Add card say "Panini Immaculate". The college set keeps its own name.
  "immaculate collection": "immaculate",
};

/** A year in front of a product's name ("2024 Panini Prizm", "2024-25 Hoops"): never part of the name. */
const LEADING_YEAR = /^(?:19|20)\d{2}(?: \d{2}(?:\d{2})?)? (?=[a-z])/;
/** The sport after a product's name ("Topps Chrome Football", "Prizm Basketball Cards"): never part of the name. */
const TRAILING_SPORT = /(?: (?:football|basketball|baseball|hockey))?(?: (?:trading )?cards?)?$/;

/**
 * One spelling for a product however it is written: case, accents, "&", apostrophes, hyphens, a
 * year in front and the sport behind all drop out, so "Bowman's Best", "BOWMANS BEST" and
 * "2024 Bowman's Best Baseball" are one product. A college Bowman reads the same with "University"
 * or "U", in either order. Names that are different products stay different (Donruss Elite is
 * never Donruss).
 */
function tidyPhrase(name: string): string {
  let phrase = setMatchPhrase(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(LEADING_YEAR, "");
  const withoutSport = phrase.replace(TRAILING_SPORT, "").trim();
  // "Topps x Bob Ross: The Joy of Basketball" keeps its own words; a bare sport is not a name.
  if (withoutSport && !/\b(?:of|the)$/.test(withoutSport)) phrase = withoutSport;
  if (/^bowmans? /.test(phrase)) {
    phrase = phrase
      .replace(/\buniversity\b/g, "u")
      .replace(/^bowman chrome u\b/, "bowman u chrome")
      .replace(/^bowmans? best u\b/, "bowman u best");
  }
  return phrase.replace(/\bsapphire edition\b/g, "sapphire");
}

function spelledOnce(name: string): string {
  const phrase = tidyPhrase(name);
  return PHRASE_ALIASES[phrase] ?? phrase;
}

/**
 * "Topps Series 2", "Topps Series One", "Topps Flagship" and "Upper Deck Series 1" are one checklist
 * each in the store: "Topps", "Upper Deck". "Topps Update Series" is "Topps Update".
 */
const FLAGSHIP_SERIES = /^(topps|upper deck) (?:series (?:[12]|one|two)|flagship)$/;
const UPDATE_SERIES = /^(topps(?: chrome)? update) series$/;

/**
 * A product's name as the checklist store files it: one spelling, with a flagship's series and an
 * Update's "Series" taken off. Two names with one phrase are one checklist.
 */
export function checklistPhrase(name: string): string {
  return spelledOnce(name).replace(FLAGSHIP_SERIES, "$1").replace(UPDATE_SERIES, "$1");
}
