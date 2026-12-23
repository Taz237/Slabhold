import { checklistNumberKey, checklistPhrase, isBaseSection, sameChecklistProduct, type ChecklistProduct } from "@/lib/cards/checklists";
import { PARALLEL_WORDS } from "@/lib/cards/data/parallel-words";
import { plainWords as plain, saysPhrase as says } from "./insert-words";
import type { MatchCard } from "./match";

/**
 * What the checklist says about a saved card, so a sold title that leaves the card number out can
 * still be told apart ("Edgecombe YouthQuake Orange /25" for the Topps Chrome #YQ-3). Pure: the
 * files load in read-card.ts. Null whenever the card isn't exactly one card on the list.
 */
export type CardFacts = {
  /** The insert, as titles write it ("youthquake"). Null for a base card. */
  insert: string | null;
  /** This player's other cards, and longer names built on this one: a title naming one is another card. */
  others: readonly string[];
  /** His team on this card, in plain words: a seller's title can print it. */
  team: string;
  /** A title with no card number can still name this card and no other. */
  numberless: boolean;
  /**
   * The owner saved "Topps Chrome" for an insert only Topps Chrome Update has, at the same number.
   * Titles that name the insert may say "Update"; ones that name `notInsert` are the other card.
   */
  updateIsSame?: true;
  notInsert?: string;
};

/** Words every title prints. An insert named only with these ("First", "Rookies") can't be told from the seller talking. */
const PLAIN_WORDS = new Set(
  "a an and of the to in on for with first base set card cards rookie rookies rc rated stars star all prospects prospect legends veterans insert inserts variation variations image short print prints ssp sp case hit hot new edition premium team teams nba nfl mlb nhl wnba basketball football baseball hockey soccer young guns debut draft picks pick common uncommon rare paper chrome retail hobby exclusive signature signatures autograph autographs auto autos signed relic relics patch patches material materials memorabilia jersey jerseys dual triple quad mvp champion champions championship hall fame world series super bowl phenom trophy winner award year future rising next generation goat king kings legend iconic limited gold silver opening day college nil debuts moment moments all-time time history best top ten hits historic number numbers star's power".split(" "),
);
/** The end of a list name that the card doesn't print. Whether it is signed or a patch is checked on its own. */
const TAIL = /\s+(?:autographs?|autos?|signatures?|relics?|patch(?:es)?|memorabilia|inserts?)$/;

const nameKey = (name: string) => plain(name).replace(/\s(?:jr|sr|ii|iii|iv|v)$/, "").replace(/\s/g, "");
const insertKeyOf = (section: string) => {
  let key = plain(section);
  while (TAIL.test(key)) key = key.replace(TAIL, "");
  return key;
};
/** "Base Rated Rookie", "Base Common": the base set. "Base Image Variations" is another card at the same number. */
const isBase = (section: string) => isBaseSection(section) || (/^base\b/i.test(section.trim()) && !/variation|autograph|patch|relic|\bs?sp\b|short print/i.test(section));
const signedSection = (section: string) => /\b(?:auto|autos|autographs?|signatures?|signed|ink|penmanship|scripts?)\b/i.test(section);
const relicSection = (section: string) => /\b(?:relics?|patch(?:es)?|materials?|memorabilia|jerseys?|swatch(?:es)?|threads)\b/i.test(section);

/** An insert's name no other title words make by chance. "Flawless Autographs" says nothing in a Panini Flawless title. */
function distinct(key: string, product: string): boolean {
  const own = plain(product).split(" ");
  return key.split(" ").some((word) => word.length > 2 && !PLAIN_WORDS.has(word) && !PARALLEL_WORDS.has(word) && !own.includes(word) && !/^\d+$/.test(word));
}

type Row = { product: ChecklistProduct; section: string; number: string; key: string; mine: boolean; team: string };
type FactCard = Pick<MatchCard, "playerName" | "year" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "isAuto" | "isRelic" | "sport">;

/** Every card with this player on it. `mine`: on their own, not beside someone else. */
function rowsOf(products: readonly ChecklistProduct[], player: string): Row[] {
  const own = nameKey(player);
  const words = plain(player).replace(/\s(?:jr|sr|ii|iii|iv|v)$/, "");
  if (own.length < 4 || !words.includes(" ")) return [];
  return products.flatMap((product) =>
    product.sections.flatMap((section) =>
      section.cards.flatMap(([number, name, team]) => {
        const mine = nameKey(name) === own;
        return mine || says(name, words) ? [{ product, section: section.name, number: checklistNumberKey(number), key: insertKeyOf(section.name), mine, team: plain(product.teams[team] ?? "") }] : [];
      }),
    ),
  );
}

const inSport = (product: ChecklistProduct, sport: string | undefined) => Boolean(sport?.trim()) && product.sport.toLowerCase() === sport!.trim().toLowerCase();
const labelOf = (card: Pick<MatchCard, "yearLabel" | "year">) => (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");

/**
 * `products`: the card's own product and every one sold under a name built on it that year (Topps
 * Chrome and Topps Chrome Update). `said`: what the owner typed or a scan read, which can name the insert.
 */
export function cardFacts(products: readonly ChecklistProduct[], card: FactCard, said = ""): CardFacts | null {
  const number = checklistNumberKey(card.cardNumber ?? "");
  const yearLabel = labelOf(card);
  if (!number || !yearLabel || !card.sport) return null;
  const listed = products.filter((product) => inSport(product, card.sport));
  const own = listed.filter((product) => sameChecklistProduct(product, { yearLabel, setBrand: card.setBrand }));
  if (own.length !== 1) return null;
  const rows = rowsOf(listed, card.playerName);
  const isOwn = (row: Row) => row.product === own[0];
  const here = rows.filter((row) => isOwn(row) && row.mine && row.number === number);
  const text = `${said} ${card.parallel ?? ""}`;
  const named = here.filter((row) => !isBase(row.section) && distinct(row.key, row.product.product) && says(text, row.key));
  const row = here.length === 1 ? here[0] : named.length === 1 ? named[0] : null;
  if (!row) return null;
  // Signed and patch cards have lists of their own: the saved card has to agree with the one it landed on.
  if (signedSection(row.section) !== Boolean(card.isAuto) || (relicSection(row.section) && !card.isRelic)) return null;

  // The owner's own words name another insert at this number, in a product named after this one.
  const elsewhere = rows.filter((other) => !isOwn(other) && other.mine && other.number === number && distinct(other.key, other.product.product) && says(said, other.key) && !says(said, row.key));
  if (elsewhere.length > 0) {
    const other = elsewhere[0];
    if (elsewhere.length > 1 || !/\bupdate$/.test(checklistPhrase(other.product.product)) || isBase(row.section)) return { insert: null, others: [], team: row.team, numberless: false };
    return { ...insertFacts(other, rows, listed, card), updateIsSame: true, notInsert: row.key };
  }
  if (!isBase(row.section)) return insertFacts(row, rows, listed, card);
  // A base card: only when it is the one card this player has, here and in every product named after this one.
  return { insert: null, others: [], team: row.team, numberless: rows.length === 1 };
}

function insertFacts(row: Row, rows: readonly Row[], listed: readonly ChecklistProduct[], card: FactCard): CardFacts {
  const mine = (other: Row) => other.product === row.product && other.section === row.section && other.number === row.number;
  // The same insert again: another number, the pair card, or the same name in the Update product.
  // Signed ones are told apart by the title's "Auto".
  const twins = rows.filter((other) => !mine(other) && other.key === row.key && signedSection(other.section) === Boolean(card.isAuto));
  // "Nickname" and "Nickname Autographs Gold" are both his: the gold one of the first reads like the second.
  const colored = rows.some((other) => other.key !== row.key && other.key && says(row.key, other.key) && row.key.replace(other.key, " ").split(" ").every((word) => !word || PARALLEL_WORDS.has(word) || PLAIN_WORDS.has(word)));
  const longer = listed.flatMap((product) => product.sections.map((section) => insertKeyOf(section.name))).filter((key) => key !== row.key && says(key, row.key));
  const rest = rows.filter((other) => other.key !== row.key && !says(row.key, other.key) && distinct(other.key, other.product.product)).map((other) => other.key);
  return { insert: row.key, others: [...new Set([...longer, ...rest])], team: row.team, numberless: distinct(row.key, row.product.product) && twins.length === 0 && !colored };
}

/**
 * The same word, or two letters next to each other swapped ("willimas"). Nothing looser: one letter
 * changed makes Jokic into Jovic. Of the 34,000 names on our lists no two players are one swap apart.
 */
function sameButSwapped(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const at = [...a].findIndex((letter, index) => letter !== b[index]);
  return a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2);
}

const FILLER = new Set("rc rookie rookies card rated sp ssp insert refractor refractors prizm prizms holo".split(" "));

/**
 * The player on this card number when the saved name is theirs with two letters swapped or card words behind it:
 * "Caleb willimas blue glitter rated rookie" on 2024 Optic #201, which the list says is Caleb
 * Williams. The number, the year and the set already say who it is, and the name has to agree: the
 * first name exact, the last name the same but for two swapped letters, and nothing else but card words. Null when unsure.
 */
export function playerAtNumber(products: readonly ChecklistProduct[], card: FactCard): string | null {
  const number = checklistNumberKey(card.cardNumber ?? "");
  const yearLabel = labelOf(card);
  const saved = plain(card.playerName).split(" ").filter(Boolean);
  if (!number || !yearLabel || saved.length < 2) return null;
  const own = products.filter((product) => inSport(product, card.sport) && sameChecklistProduct(product, { yearLabel, setBrand: card.setBrand }));
  const at = [...new Set(own.flatMap((product) => product.sections.flatMap((section) => section.cards.filter(([no]) => checklistNumberKey(no) === number).map(([, player]) => player.trim()))))];
  if (at.some((player) => nameKey(player) === nameKey(card.playerName))) return null;
  const extra = new Set([...plain(card.parallel ?? "").split(" "), ...plain(card.setBrand).split(" "), ...FILLER]);
  const fits = at.filter((player) => {
    const name = plain(player).replace(/\s(?:jr|sr|ii|iii|iv|v)$/, "").split(" ");
    if (name.length < 2 || name[name.length - 1].length < 5) return false;
    const typed = saved.slice(0, name.length);
    const rest = saved.slice(name.length).filter((word) => !/^(?:jr|sr|ii|iii|iv|v)$/.test(word));
    return typed.length === name.length && typed.slice(0, -1).every((word, index) => word === name[index]) && sameButSwapped(typed[typed.length - 1], name[name.length - 1]) && rest.every((word) => extra.has(word));
  });
  return fits.length === 1 ? fits[0] : null;
}
