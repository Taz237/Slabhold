import { parallelMatchKey } from "@/lib/cards/parallels";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { checklistNumberKey, isBaseSection, sameChecklistProduct } from "@/lib/cards/checklists";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import type { ScanGrade, ScanMatch, ScanRead } from "./match";
import type { PictureCard, PictureGrade } from "./picture";
import { nameKey } from "./player-lookup";
import { readRawCardText, type RawCardRead, type RawPlayerHit } from "./raw-text";

/**
 * A card the scan was told, not one it read: the picture match's answer, a card collectors
 * already confirmed for this photo, or the guess the collector tapped. The scan is then read as
 * that card (its player, year, set and card #), and everything of ours runs on it as on any read:
 * the checklist fills and confirms it, and the printed serial number and the color words the card
 * shows still decide the parallel. Pure.
 *
 * The told player replaces every name the text reader found, on both sides. A name in the back's
 * bio (a card of one player that mentions another) can't become the player.
 */
export type NamedCard = {
  playerName: string;
  /** From our player list, or the product's name. "" when neither says. */
  sport: string;
  /** Our season label: "2019-20" for basketball and hockey, "2019" otherwise. */
  yearLabel: string;
  /** Our own set name when we list the set, else the product as it was given. */
  setBrand: string;
  /** The set is one we list (lib/card-options SETS). Otherwise our checklists can't have it. */
  setKnown: boolean;
  cardNumber: string;
  /** Pick-list label only ("Chrome" on an HC card). Not part of the card, and not saved. */
  insertName?: string;
};

const rosterByKey = new WeakMap<readonly IndexedDirectoryPlayer[], Map<string, IndexedDirectoryPlayer[]>>();

/** The one roster player with this name (in this sport, when it is known). Null for none, or more than one. */
function rosterPlayer(name: string, sport: string, directory: readonly IndexedDirectoryPlayer[]): IndexedDirectoryPlayer | null {
  let index = rosterByKey.get(directory);
  if (!index) {
    index = new Map();
    for (const player of directory) {
      if (player.more) continue;
      const key = nameKey(player.name);
      index.set(key, [...(index.get(key) ?? []), player]);
    }
    rosterByKey.set(directory, index);
  }
  const found = (index.get(nameKey(name)) ?? []).filter((player) => !sport || player.sport === sport);
  return found.length === 1 ? found[0] : null;
}

/** Words that say who made a set, not which set it is. */
const MAKER_WORDS = new Set(["panini", "topps", "nba", "nfl", "mlb", "nhl", "the"]);

const setWords = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((word) => word && !MAKER_WORDS.has(word))
    .sort()
    .join(" ");

/**
 * Our own name for a product, when we list it: "Prizm" by Panini is "Panini Prizm". Only a name
 * that covers every word given counts ("Skybox E-X2001" is not "Skybox"). "" when we don't list it.
 */
function listedSetName(setBrand: string, maker: string, directory: readonly IndexedDirectoryPlayer[]): string {
  const want = setWords(setBrand);
  if (!want) return "";
  const tries = maker && !setBrand.toLowerCase().startsWith(maker.toLowerCase()) ? [`${maker} ${setBrand}`, setBrand] : [setBrand];
  for (const words of tries) {
    const read = readRawCardText([`2020 ${words}`.toUpperCase()], directory, { side: "front" });
    const exact = read.printedSets.find((name) => setWords(name) === want);
    if (exact) return exact;
  }
  return "";
}

/** A basketball or hockey year is a season: 2019 is 2019-20. The WNBA plays inside one year. */
function seasonLabel(year: string, sport: string, setBrand: string): string {
  const label = year.trim().replace(/^(\d{4})-\d{2}(\d{2})$/, "$1-$2");
  if (!/^\d{4}$/.test(label)) return label;
  if ((sport !== "Basketball" && sport !== "Hockey") || /\bwnba\b/i.test(setBrand)) return label;
  const start = Number(label);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** A card as it was told, in our own names: the roster's spelling and sport, our season and our set name. */
export function namedCardFrom(card: PictureCard, directory: readonly IndexedDirectoryPlayer[]): NamedCard {
  const player = rosterPlayer(card.playerName, card.sport ?? "", directory) ?? rosterPlayer(card.playerName, "", directory);
  const sport = card.sport || player?.sport || "";
  const listed = listedSetName(card.setBrand, card.maker ?? "", directory);
  const given = card.maker && !card.setBrand.toLowerCase().startsWith(card.maker.toLowerCase()) ? `${card.maker} ${card.setBrand}` : card.setBrand;
  const setBrand = listed || given;
  return {
    playerName: player?.name ?? card.playerName,
    sport,
    yearLabel: seasonLabel(card.year, sport, setBrand),
    setBrand,
    setKnown: Boolean(listed),
    cardNumber: card.cardNumber.replace(/^#/, "").trim(),
  };
}

/** One card, however it is spelled. */
export const namedKey = (card: Pick<NamedCard, "playerName" | "yearLabel" | "setBrand" | "cardNumber">) =>
  [nameKey(card.playerName), card.yearLabel, setWords(card.setBrand), checklistNumberKey(card.cardNumber)].join("|");

/** The told player as a hit on the front's nameplate. Not on our list: no hit, the name as printed text. */
function playerHit(named: NamedCard, directory: readonly IndexedDirectoryPlayer[]): RawPlayerHit | null {
  const player = rosterPlayer(named.playerName, named.sport, directory);
  if (!player) return null;
  return { name: player.name, sport: player.sport, score: 1, line: named.playerName, nameplate: true, ...(player.team ? { team: player.team } : {}) };
}

/** A side with no name on it, and none of the year, set or card # that the told card now gives. */
function quiet(side: RawCardRead, named: NamedCard): RawCardRead {
  return {
    ...side,
    players: [],
    printedName: "",
    printedNameAnchored: false,
    yearLabel: "",
    setNames: [],
    printedSets: [],
    productText: "",
    ruledOutSets: undefined,
    seasonOpen: undefined,
    ...(named.cardNumber ? { cardNumber: "", letterCodes: [], codeHints: [] } : {}),
  };
}

/**
 * The slab's grader, grade and cert as the picture match read them, over the label's own. A
 * field it didn't give keeps the label's read: our label reader is the backup.
 */
function withSlabRead<T extends Extract<ScanRead, { kind: "slab" }>>(read: T, slab: PictureGrade | null | undefined): T {
  if (!slab) return read;
  const label = { ...read.label };
  if (slab.company) label.grader = slab.company;
  if (slab.grade) {
    label.gradeNumber = slab.grade;
    label.gradeNumberRead = true;
    label.authentic = false;
    delete label.gradeChoices;
  }
  if (slab.cert) label.certNumber = slab.cert;
  if (label.certNumber && label.cardNumber.replace(/\D/g, "") === label.certNumber.replace(/\D/g, "")) label.cardNumber = "";
  return { ...read, label };
}

/** The same for a slab whose label didn't read: whatever the picture match gave, over what was left open. */
function withPictureGrade(grade: ScanGrade, slab: PictureGrade): ScanGrade {
  const { choices, ...rest } = grade;
  return {
    ...rest,
    company: slab.company || grade.company,
    certNumber: slab.cert || grade.certNumber,
    ...(slab.grade ? { number: slab.grade, authentic: false } : choices ? { choices } : {}),
  };
}

/**
 * The scan's own read, as the card it was told. The player, year, set and card # are the told
 * card's. What the card itself shows of its version stays as read: the serial number, the color
 * and finish words, the rookie and autograph marks, the maker the back signs.
 */
export function readAsNamed(read: ScanRead, told: { named?: NamedCard | null; slabRead?: PictureGrade | null }, directory: readonly IndexedDirectoryPlayer[]): ScanRead {
  const named = told.named;
  if (read.kind === "slab") {
    const graded = withSlabRead(read, told.slabRead);
    if (!named) return graded;
    return {
      ...graded,
      label: {
        ...graded.label,
        playerText: named.playerName,
        yearLabel: named.yearLabel,
        setName: named.setKnown ? named.setBrand : "",
        setText: named.setKnown ? "" : named.setBrand,
        ...(named.cardNumber ? { cardNumber: named.cardNumber } : {}),
      },
      back: graded.back ? quiet(graded.back, named) : graded.back,
    };
  }
  if (read.cased && told.slabRead) read = { ...read, cased: { ...read.cased, grade: withPictureGrade(read.cased.grade, told.slabRead) } };
  if (!named) return read;
  const hit = playerHit(named, directory);
  const front: RawCardRead = {
    ...read.front,
    players: hit ? [hit] : [],
    printedName: hit ? "" : named.playerName,
    printedNameAnchored: !hit,
    yearLabel: named.yearLabel,
    setNames: named.setKnown ? [named.setBrand] : [],
    printedSets: named.setKnown ? [named.setBrand] : [],
    productText: named.setKnown ? "" : named.setBrand,
    ...(named.sport && !read.front.sportHint ? { sportHint: named.sport } : {}),
    ...(named.cardNumber ? { cardNumber: named.cardNumber, letterCodes: [], codeHints: [] } : {}),
  };
  return { ...read, front, back: read.back ? quiet(read.back, named) : read.back };
}

/** A told card from a request body (the sold lookup re-reads the scan on the server). Null when it isn't one. */
export function namedCardFromBody(value: unknown): NamedCard | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const text = (item: unknown, limit: number) => (typeof item === "string" ? item.replace(/\s+/g, " ").trim().slice(0, limit) : "");
  const named: NamedCard = {
    playerName: text(row.playerName, 80),
    sport: text(row.sport, 24),
    yearLabel: text(row.yearLabel, 12),
    setBrand: text(row.setBrand, 80),
    setKnown: row.setKnown === true,
    cardNumber: text(row.cardNumber, 20),
  };
  return named.playerName && named.yearLabel && named.setBrand ? named : null;
}

/**
 * The card #s our checklists list for the told player in the told year and set. Null when no
 * loaded checklist is that set (we can't check), an empty list when the set is there and the
 * player isn't.
 */
export function listedNumbersFor(named: NamedCard, checklists: readonly ChecklistProduct[]): string[] | null {
  const products = checklists.filter(
    (product) => sameChecklistProduct(product, { yearLabel: named.yearLabel, setBrand: named.setBrand }) && (!named.sport || product.sport.toLowerCase() === named.sport.toLowerCase()),
  );
  if (products.length === 0) return null;
  const player = nameKey(named.playerName);
  const numbers: string[] = [];
  // The base set's card first, then inserts and autographs, the way the pick list orders a player's cards.
  const sections = products.flatMap((product) => product.sections).sort((left, right) => Number(isBaseSection(right.name)) - Number(isBaseSection(left.name)));
  for (const section of sections) {
    for (const [number, name] of section.cards) {
      if (nameKey(name) === player && !numbers.some((seen) => checklistNumberKey(seen) === checklistNumberKey(number))) numbers.push(number);
    }
  }
  return numbers;
}

/** The most checklist cards offered beside the told one when they disagree. */
const MAX_LISTED_CHOICES = 4;

/**
 * The told card # against our checklist for the same player and set. They agree (or we have no
 * list to check with): null. They disagree: both, to pick from. The told card first, then the
 * checklist's. Never a pick of ours.
 */
export function numberDisagreement(named: NamedCard, checklists: readonly ChecklistProduct[]): NamedCard[] | null {
  if (!named.cardNumber) return null;
  const listed = listedNumbersFor(named, checklists);
  if (!listed || listed.length === 0) return null;
  if (listed.some((number) => checklistNumberKey(number) === checklistNumberKey(named.cardNumber))) return null;
  return [named, ...listed.slice(0, MAX_LISTED_CHOICES).map((cardNumber) => ({ ...named, cardNumber }))];
}

const hintKey = (name: string) => parallelMatchKey(name) || name.trim().toLowerCase();

/**
 * A parallel the picture match suggested, used only as a tie-breaker: the top card's version is
 * still open (no serial number or color word decided it) and our own list for the card has
 * several versions left. The suggested one (the first that is on our list) moves to the top of
 * the choices. It is never named as the parallel: the collector's tap does that. With no list of
 * ours, nothing changes.
 */
export function withParallelHint(matches: ScanMatch[], hints: readonly string[]): ScanMatch[] {
  const top = matches[0];
  if (!top || hints.length === 0 || top.parallel.trim()) return matches;
  // A serial number was read and several versions share that print run: only those are in the running.
  const listed = top.serialRun != null ? top.parallelOptions : [...top.parallelOptions, ...(top.versions ?? [])];
  if (listed.length < 2) return matches;
  const hinted = hints.map((hint) => listed.find((option) => hintKey(option.name) === hintKey(hint))).find(Boolean);
  if (!hinted || hintKey(top.parallelOptions[0]?.name ?? "") === hintKey(hinted.name)) return matches;
  const parallelOptions = [hinted, ...top.parallelOptions.filter((option) => hintKey(option.name) !== hintKey(hinted.name))];
  return [{ ...top, parallelOptions }, ...matches.slice(1)];
}
