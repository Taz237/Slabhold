import { SETS, isValidCardNumber, yearOptionsForSport } from "@/lib/card-options";
import type { AddPlayerHit } from "@/lib/cards/add-flow-players";
import { insertKey, seedInsert } from "@/lib/cards/data/popular-inserts";
import { PARALLEL_WORDS } from "@/lib/cards/data/parallel-words";
import { nameLooksWrong } from "@/lib/cards/name-print";
import { parallelMatchKey, parallelsForSet } from "@/lib/cards/parallels";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { compactNorm, normInterest } from "@/lib/social/follow-rank";

/**
 * A whole card title in the Add search box ("2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe
 * (/49)"). It used to be saved as the player's name, so the feed printed all of it and the price
 * search looked for a player called "(/49)".
 *
 * This finds the player inside, and the details the title states plainly. It returns null for
 * anything that isn't clearly a title, so a typed name stays exactly as it was typed. It never picks
 * between two readings: what isn't certain is left for the person to answer on the next screens.
 */
export type TitleFields = { yearLabel?: string; setBrand?: string; cardNumber?: string; serialRun?: string; parallel?: string };

export type CardTitle = {
  /** Players on our list whose full name is in the title. */
  hits: AddPlayerHit[];
  /** Exactly one player, standing alone. Only then does Enter pick them. */
  sure: boolean;
  /** A player we don't list, when the words left over can only be a name. Offered, never picked for them. */
  typed: string;
  insert: string | null;
  fields: TitleFields;
};

export const TITLE_HINT = "That looks like a whole card title. Type just the player's name.";

type Mark = "year" | "run" | "number" | "grade" | "break";
type Token = { raw: string; key: string; mark?: Mark };

const words = (text: string) => new Set(text.split(" "));
const SPORT_WORDS = words("basketball football baseball hockey soccer");
const SUFFIXES = words("jr sr ii iii iv junior senior");
/** Print that says nothing about who is on the card. */
const LABEL_WORDS = words(
  "rc rookie rookies card cards rated insert panini nba nfl mlb nhl wnba auto autos autograph autographs signature signatures signed jersey patch relic memorabilia ssp sp case hit short print 1st first edition mint nm gem raw graded psa bgs sgc cgc tag invest hot numbered parallel refractor refractors prizm prizms the of and a base",
);
/** A word that is only ever a maker or a product. */
const MAKER = /\b(?:topps|bowman|panini|donruss|prizm|optic|mosaic|upper deck|fleer|skybox|o-pee-chee)\b/i;
const SET_WORDS = words(
  "topps bowman donruss prizm chrome finest select optic mosaic leaf pacific fleer score upper deck skybox hoops contenders phoenix heritage update sapphire stadium club origins certified spectra immaculate obsidian revolution court kings noir absolute flawless chronicles inception draft picks collegiate university elite wnba opee chee instant now series tim hortons",
);
/** Inserts named in two words that sit right after the set. */
const AFTER_SET_INSERTS = ["zero gravity", "clutch city", "rookie signatures"];
/** Many products share these names, so on their own they don't say which set it is. */
const VAGUE_SETS = new Set(["Topps", "Bowman", "Upper Deck", "Leaf", "Fleer", "Panini Optic"]);

const keyOf = (text: string) => compactNorm(normInterest(text));

function tokensOf(title: string): Token[] {
  const marks: { mark: Mark; raw: string }[] = [];
  const put = (mark: Mark) => (match: string, value?: string) => {
    marks.push({ mark, raw: typeof value === "string" ? value : match });
    return ` \u0001${marks.length - 1} `;
  };
  const text = title
    .replace(/,\s*(?=(?:jr|sr|ii|iii|iv)\b)/gi, " ")
    .replace(/\b(?:PSA|BGS|BVG|SGC|CGC|TAG|CSG|HGA)\s*(?:(?:gem|mint|gm|mt|nm)\b[\s-]*)*\d{1,2}(?:\.5)?(?:\s?\/\s?\d+)?(?![\w/])/gi, put("grade"))
    .replace(/(?<![\w/#])((?:19|20)\d\d\s?[-–/]\s?(?:(?:19|20)\d\d|\d\d))(?![\w/-])/g, put("year"))
    .replace(/(?<![\w./])#?\d{0,5}\s?\/\s?(\d{1,5})(?![\w/.])/g, put("run"))
    // "#'d" and "#d" mean numbered.
    .replace(/#\s?'?d\b/gi, " ")
    .replace(/#\s?([A-Z0-9]+(?:-[A-Z0-9]+)*)(?![\w/])/gi, put("number"))
    .replace(/(?<![\w/#-])((?:19|20)\d\d)(?![\w/-])/g, put("year"))
    .replace(/\s[-–—]+\s|[|,;:/+&•·()[\]{}"!]+/g, " \u0002 ");
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((raw): Token => {
      if (raw === "\u0002") return { raw: "", key: "", mark: "break" };
      if (raw.startsWith("\u0001")) return { ...marks[Number(raw.slice(1))], key: "" };
      return { raw, key: keyOf(raw) };
    })
    .filter((token) => token.mark || token.key);
}

const directoryIndexes = new WeakMap<readonly IndexedDirectoryPlayer[], { byName: Map<string, IndexedDirectoryPlayer[]>; teams: Set<string> }>();

function indexOf(directory: readonly IndexedDirectoryPlayer[]) {
  let index = directoryIndexes.get(directory);
  if (!index) {
    index = { byName: new Map(), teams: new Set() };
    for (const player of directory) {
      const same = index.byName.get(player.compact);
      if (same) same.push(player);
      else index.byName.set(player.compact, [player]);
      for (const word of normInterest(player.team ?? "").split(" ")) if (word) index.teams.add(word);
    }
    directoryIndexes.set(directory, index);
  }
  return index;
}

type Span = { start: number; end: number; players: IndexedDirectoryPlayer[] };

/** Full names in the title. "Ken Griffey" inside "Ken Griffey Jr." is the longer one only. */
function namesIn(tokens: readonly Token[], byName: Map<string, IndexedDirectoryPlayer[]>): Span[] {
  const found: Span[] = [];
  for (let start = 0; start < tokens.length; start += 1) {
    let joined = "";
    for (let end = start; end < Math.min(tokens.length, start + 6) && !tokens[end].mark; end += 1) {
      joined += tokens[end].key;
      // A single word is never a name here.
      const players = end > start ? byName.get(joined) : undefined;
      if (players) found.push({ start, end: end + 1, players });
    }
  }
  return found.filter((span) => !found.some((other) => other !== span && other.start <= span.start && other.end >= span.end && other.end - other.start > span.end - span.start));
}

export function readCardTitle(query: string, directory: readonly IndexedDirectoryPlayer[]): CardTitle | null {
  const title = query.trim().replace(/\s+/g, " ");
  const tokens = tokensOf(title);
  const printed = tokens.filter((token) => token.mark && token.mark !== "break").length;
  if (printed === 0 && !MAKER.test(title)) return null;
  const { byName, teams } = indexOf(directory);
  const known = (token: Token | undefined) =>
    !token || Boolean(token.mark) || SPORT_WORDS.has(token.key) || LABEL_WORDS.has(token.key) || SET_WORDS.has(token.key) || PARALLEL_WORDS.has(token.key) || teams.has(token.key) || /\d/.test(token.key);

  const spans = namesIn(tokens, byName);
  // A name and nothing else is a name.
  if (spans.length === 1 && spans[0].start === 0 && spans[0].end === tokens.length) return null;
  // A print run is never part of a name. A year or a number can be ("2016 Chicago Cubs").
  const certain = nameLooksWrong(title) || tokens.some((token) => token.mark === "run") || (printed > 0 && MAKER.test(title));

  let hits: AddPlayerHit[] = [];
  let sure = false;
  let typed = "";
  let at: { start: number; end: number } | null = null;
  const only = spans.length === 1 ? spans[0] : null;
  if (only && SUFFIXES.has(tokens[only.end]?.key ?? "")) {
    // "Josh Allen III" is not the Josh Allen we list.
    at = { start: only.start, end: only.end + 1 };
    typed = tokens.slice(at.start, at.end).map((token) => token.raw).join(" ");
  } else if (spans.length > 0) {
    hits = spans.flatMap((span) => span.players.map((player) => ({ name: player.name, sport: player.sport, ...(player.team ? { team: player.team } : {}) })));
    // A stranger right against the name could be the rest of a longer one.
    sure = only !== null && known(tokens[only.start - 1]) && known(tokens[only.end]);
    if (!sure && !certain) return null;
    at = only;
  } else {
    if (!certain) return null;
    at = leftoverName(tokens, known);
    if (at) typed = tokens.slice(at.start, at.end).map((token) => token.raw).join(" ");
  }

  const said = new Set(tokens.filter((token) => SPORT_WORDS.has(token.key)).map((token) => token.key));
  const sports = new Set(hits.map((hit) => hit.sport.toLowerCase()));
  // The one player, in another sport than the title says, is somebody else with that name.
  if (said.size > 0 && hits.length > 0 && ![...said].some((sport) => sports.has(sport))) sure = false;
  if (hits.length > 1 && said.size === 1) {
    const inSport = hits.filter((hit) => said.has(hit.sport.toLowerCase()));
    if (only && inSport.length > 0) hits = inSport;
  }
  if (only && hits.length > 1) sure = false;
  const sport = hits.length === 1 && sure ? hits[0].sport : said.size === 1 ? [...said][0] : "";
  const insert = insertIn(tokens, at);
  return { hits, sure, typed, insert, fields: fieldsOf(tokens, at, sport, insert) };
}

/** The words no label prints, when they are one run of two to four and nothing beside them could be part of the name. */
function leftoverName(tokens: readonly Token[], known: (token: Token | undefined) => boolean): { start: number; end: number } | null {
  const strange = tokens.flatMap((token, index) => (known(token) || SUFFIXES.has(token.key) ? [] : [index]));
  if (strange.length < 2 || strange.length > 4) return null;
  const start = strange[0];
  let end = strange[strange.length - 1] + 1;
  if (end - start !== strange.length) return null;
  if (SUFFIXES.has(tokens[end]?.key ?? "")) end += 1;
  // "Jean Luc Black": a color or a team can be a last name, so the person says which.
  const clear = (token: Token | undefined) => !token || Boolean(token.mark) || SPORT_WORDS.has(token.key) || SET_WORDS.has(token.key) || LABEL_WORDS.has(token.key);
  return clear(tokens[start - 1]) && clear(tokens[end]) ? { start, end } : null;
}

function insertIn(tokens: readonly Token[], name: { start: number; end: number } | null): string | null {
  for (let start = 0; start < tokens.length; start += 1) {
    if (tokens[start].mark || (name && start >= name.start && start < name.end)) continue;
    const pair = tokens[start + 1] && !tokens[start + 1].mark ? seedInsert(`${tokens[start].raw} ${tokens[start + 1].raw}`) : null;
    const insert = pair ?? seedInsert(tokens[start].raw);
    if (insert) return insert.name;
  }
  return null;
}

function fieldsOf(tokens: readonly Token[], name: { start: number; end: number } | null, sport: string, insert: string | null): TitleFields {
  const fields: TitleFields = {};
  const values = (mark: Mark) => [...new Set(tokens.filter((token) => token.mark === mark).map((token) => token.raw.toUpperCase()))];

  const years = values("year");
  const year = years.length === 1 ? seasonFor(years[0], sport) : null;
  if (year) fields.yearLabel = year;

  const numbers = values("number");
  // Six digits and up is a slab's cert number.
  const number = numbers.length === 1 && isValidCardNumber(numbers[0]) && !/^\d{6,}$/.test(numbers[0]) && (/\d/.test(numbers[0]) || numbers[0].length > 2) ? numbers[0] : null;
  if (number) fields.cardNumber = number;

  const runs = [...new Set(tokens.filter((token) => token.mark === "run").map((token) => Number(token.raw)))];
  if (runs.length === 1 && runs[0] >= 1) fields.serialRun = String(runs[0]);

  const set = setIn(tokens, name);
  // Bowman packs its chrome cards (BCP-12) in Bowman boxes, so "Bowman Chrome" doesn't say which.
  if (set && !(/^bowman/i.test(set.name) && /^BC/.test(numbers[0] ?? ""))) {
    fields.setBrand = set.name;
    const parallel = insert ? null : parallelIn(tokens, name, set);
    if (parallel) fields.parallel = parallel;
  }
  return fields;
}

/** The season as the Year step lists it. One year on a basketball or hockey card is only half a season. */
function seasonFor(printed: string, sport: string): string | null {
  const [first, second] = printed.split(/\s?[-–/]\s?/);
  const listed = sport ? sport[0].toUpperCase() + sport.slice(1).toLowerCase() : "";
  const seasons = /^(?:basketball|hockey)$/i.test(listed);
  if (!second) return listed && !seasons && !/^soccer$/i.test(listed) && yearOptionsForSport(listed).includes(first) ? first : null;
  if (Number(second.slice(-2)) !== (Number(first) + 1) % 100) return null;
  const label = `${first}-${second.slice(-2)}`;
  return seasons && yearOptionsForSport(listed).includes(label) ? label : null;
}

type SetSpan = { name: string; start: number; end: number };

/** Ways a title writes each set, longest first: "Panini Prizm" is often just "Prizm". */
const SET_SPELLINGS: { name: string; keys: string[] }[] = SETS.flatMap((name) => {
  const short = name.replace(/^Panini /, "");
  const spellings = name === "Donruss Optic" ? [name, "Optic"] : name === "Panini Optic" || short === name ? [name] : [name, short];
  return spellings.map((text) => ({ name, keys: text.split(/\s+/).map(keyOf).filter(Boolean) }));
}).sort((a, b) => b.keys.length - a.keys.length);

function setIn(tokens: readonly Token[], name: { start: number; end: number } | null): SetSpan | null {
  let found: SetSpan | null = null;
  const inName = (index: number) => Boolean(name && index >= name.start && index < name.end);
  for (let start = 0; start < tokens.length && !found; start += 1) {
    if (tokens[start].mark || inName(start)) continue;
    const hit = SET_SPELLINGS.find(({ keys }) => keys.every((key, offset) => tokens[start + offset]?.key === key && !inName(start + offset)));
    if (hit) found = { name: hit.name, start, end: start + hit.keys.length };
  }
  if (!found || VAGUE_SETS.has(found.name)) return null;
  const own = new Set(found.name.split(/\s+/).map(keyOf));
  const prizms = /prizm|select/i.test(found.name);
  // In front of it: nothing, print, the maker or the sport.
  const before = tokens[found.start - 1];
  if (before && !before.mark && !inName(found.start - 1) && before.key !== "panini" && !SPORT_WORDS.has(before.key)) return null;
  // Behind it, past the sport: a word we don't know could be the rest of a longer set name ("Topps Chrome Sonic").
  let next = found.end;
  while (tokens[next] && SPORT_WORDS.has(tokens[next].key)) next += 1;
  const after = tokens[next];
  const pair = `${tokens[next]?.key ?? ""} ${tokens[next + 1]?.key ?? ""}`;
  const ends = !after || Boolean(after.mark) || inName(next) || /^(?:rc|rookie)$/.test(after.key) || AFTER_SET_INSERTS.includes(pair) || seedInsert(after.raw) !== null;
  if (!ends) return null;
  // Another set's word anywhere else means the title isn't saying one thing.
  const { start, end } = found;
  const other = tokens.some((token, index) => !token.mark && (index < start || index >= end) && !inName(index) && SET_WORDS.has(token.key) && !(own.has(token.key) || (prizms && token.key === "prizm")));
  return other ? null : found;
}

/** The words left over, when they are exactly one parallel on that set's own list. The Parallel step still asks. */
function parallelIn(tokens: readonly Token[], name: { start: number; end: number } | null, set: SetSpan): string | null {
  const plain = words("rc rookie card panini prizm prizms refractor refractors");
  const left = tokens.filter((token, index) => !token.mark && !(index >= set.start && index < set.end) && !(name && index >= name.start && index < name.end) && !SPORT_WORDS.has(token.key) && !plain.has(token.key));
  if (left.length === 0) return null;
  const key = insertKey(left.map((token) => token.raw).join(" "));
  const listed = parallelsForSet(set.name).filter((item) => insertKey(item.replace(/\b(?:prizms?|refractors?)\b/gi, " ")) === key);
  return new Set(listed.map(parallelMatchKey)).size === 1 ? listed[0] : null;
}
