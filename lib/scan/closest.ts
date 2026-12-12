import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { ScanMatch } from "./match";
import { nameKey } from "./player-lookup";

/**
 * Never a dead end. When a scan read a player and nothing that names the card (no year, set or
 * card #), the collector is shown that player's real cards from our checklists to pick from,
 * oldest first, with cards other collectors confirmed for the same read on top. Pure: the hub
 * loads the lists (closest-load.ts) and wires the pick.
 *
 * These are choices, never an answer: they are kept apart from the scan's matches, nothing is
 * preselected, and the scan itself stays open until the collector taps one. Open beats wrong.
 */

/**
 * One sport's base-set cards by player, built from the checklist store
 * (scripts/build-player-cards.ts). `players` maps a name key to "product:number" pairs joined
 * with ";" where product is a place in `products`.
 */
export type PlayerCards = {
  sport: string;
  products: [yearLabel: string, product: string][];
  players: Record<string, string>;
};

export type ClosestCard = {
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  /** How many collectors confirmed this card for the same read. Left out for a checklist card. */
  confirmed?: number;
  /** The insert this card # is in ("No Limit" for NL-22), so two codes in one set read apart. */
  insertName?: string;
  /** A Hoops or Bowman row under a card the Topps checklist placed: shown last, with a label. */
  otherBrand?: true;
};

/** The most choices shown. A player with more gets "Add it step by step" under the list, as always. */
export const MAX_CLOSEST = 8;

/** The index for one sport. Base-set sections only: an insert or an autograph needs its back to be told apart. */
export function buildPlayerCards(products: readonly ChecklistProduct[], isBase: (section: string) => boolean): PlayerCards {
  const sorted = [...products].sort((a, b) => a.yearLabel.localeCompare(b.yearLabel) || a.product.localeCompare(b.product));
  const players = new Map<string, string[]>();
  sorted.forEach((product, place) => {
    for (const section of product.sections) {
      if (!isBase(section.name)) continue;
      for (const [number, player] of section.cards) {
        const key = nameKey(player);
        // One player per card: a leaders card or a checklist ("Gretzky / Lemieux") is nobody's base card.
        if (!key || /[\/,&]/.test(player)) continue;
        const entry = `${place}:${number}`;
        const list = players.get(key) ?? [];
        if (!list.includes(entry)) list.push(entry);
        players.set(key, list);
      }
    }
  });
  return {
    sport: sorted[0]?.sport ?? "",
    products: sorted.map((product) => [product.yearLabel, product.product]),
    players: Object.fromEntries([...players.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => [key, list.join(";")])),
  };
}

/** One card, however it is spelled: "1985-86 Topps #9" and "1985-86 TOPPS 9" are one key. */
export const cardKey = (card: Pick<ClosestCard, "yearLabel" | "setBrand" | "cardNumber">) =>
  [card.yearLabel, card.setBrand, card.cardNumber].map((part) => part.toLowerCase().replace(/[^a-z0-9]+/g, "")).join("|");

/**
 * The player's cards to pick from: confirmed ones first (most confirmed first), then the
 * checklists', oldest first. Each card once. Empty when we know no card of theirs.
 */
export function closestCards(player: { name: string; sport: string }, index: PlayerCards | null, confirmed: readonly ClosestCard[] = []): ClosestCard[] {
  return allPlayerCards(player, index, confirmed).slice(0, MAX_CLOSEST);
}

/** Every card of the player's, in the pick list's order, with no cap: what a confirmation is checked against. */
function allPlayerCards(player: { name: string; sport: string }, index: PlayerCards | null, confirmed: readonly ClosestCard[] = []): ClosestCard[] {
  const out: ClosestCard[] = [];
  const seen = new Set<string>();
  const add = (card: ClosestCard) => {
    const key = cardKey(card);
    if (!card.yearLabel || !card.setBrand || !card.cardNumber || seen.has(key)) return;
    seen.add(key);
    out.push(card);
  };
  for (const card of [...confirmed].sort((a, b) => (b.confirmed ?? 0) - (a.confirmed ?? 0))) {
    if (nameKey(card.playerName) === nameKey(player.name)) add({ ...card, playerName: player.name });
  }
  for (const entry of (index?.players[nameKey(player.name)] ?? "").split(";").filter(Boolean)) {
    const at = entry.indexOf(":");
    const product = index!.products[Number(entry.slice(0, at))];
    if (!product) continue;
    add({ playerName: player.name, sport: index!.sport || player.sport, yearLabel: product[0], setBrand: product[1], cardNumber: entry.slice(at + 1) });
  }
  return out;
}

/**
 * A card we know: the checklists put this player on this year, set and card #. A confirmation is
 * only ever saved or shown for one of these, so nobody can seed a made-up choice.
 */
export function isKnownCard(card: ClosestCard, index: PlayerCards | null): boolean {
  return indexedCardOf(card, index) !== null;
}

/**
 * The checklist's own year, set and card # for a card ("1985-86 T.o.p.p.s #9" is 1985-86 Topps #9),
 * and its sport as the list names it. The player name stays as given: the index keeps only name keys.
 * Null for a card the checklists don't have for that player.
 */
export function indexedCardOf(card: ClosestCard, index: PlayerCards | null): ClosestCard | null {
  if (!index || !card.playerName) return null;
  const key = cardKey(card);
  return allPlayerCards({ name: card.playerName, sport: card.sport }, index).find((known) => cardKey(known) === key) ?? null;
}

/**
 * The read a confirmed card is filed under: its own player and sport, and nothing else. A
 * confirmation's key must be this, so a card is never filed under another player's read.
 */
export function confirmKeyOf(card: Pick<ClosestCard, "playerName" | "sport">): string {
  return readKeyOf({ playerName: card.playerName, sport: card.sport });
}

/** A choice as a row for the pick list: the card's identity, everything else open. Never a scan's own match. */
export function closestMatch(card: ClosestCard): ScanMatch {
  return {
    catalogId: null,
    playerName: card.playerName,
    sport: card.sport,
    yearLabel: card.yearLabel,
    setBrand: card.setBrand,
    cardNumber: card.cardNumber,
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: false,
    isAuto: false,
    grade: null,
    score: 0,
    sureness: { player: "sure", year: "unsure", set: "unsure", number: "unsure", parallel: "unsure" },
    parallelOptions: [],
    ...(card.insertName ? { insertName: card.insertName } : {}),
    ...(card.otherBrand ? { otherBrand: true as const } : {}),
  };
}

/**
 * The scan read the player, the year and the set, but no card #, and the checklist for that year
 * and set lists the player at more than one (ScanMatch.cardChoices): those cards, to pick from.
 * Sold titles never choose between them. Null when the top card has no such list.
 */
export function checklistChoices(matches: readonly ScanMatch[]): ScanChoices | null {
  const top = matches[0];
  if (top && top.playerName.trim() && !top.setBrand.trim() && (top.setChoices?.length ?? 0) > 1) return setChoicesOf(top);
  if (!top || top.cardNumber.trim() || !top.playerName.trim() || !top.cardChoices?.length) return null;
  return {
    player: top.playerName,
    readKey: readKeyOf({ playerName: top.playerName, sport: top.sport }),
    read: `${top.yearLabel} ${top.setBrand}`.trim(),
    cards: top.cardChoices.map((choice) => ({
      playerName: top.playerName,
      sport: top.sport,
      yearLabel: top.yearLabel,
      setBrand: top.setBrand,
      cardNumber: choice.cardNumber,
      ...(choice.insertName ? { insertName: choice.insertName } : {}),
    })),
  };
}

/** Choices for the collector, kept apart from the scan's matches: the player, what was read, and the cards to pick from. */
export type ScanChoices = {
  player: string;
  readKey: string;
  /** What the scan did read beside the player ("2026-27 Topps", or the year alone), for the line over the list. */
  read: string;
  /** What is still open: the card # (the default), or the set. */
  open?: "set";
  cards: ClosestCard[];
};

/**
 * The set is open and two or more sets fit (ScanMatch.setChoices): one row per set, each with its
 * set name, the sets with him at the # read first. The scan stays open until one is tapped.
 */
function setChoicesOf(top: ScanMatch): ScanChoices {
  return {
    player: top.playerName,
    readKey: readKeyOf({ playerName: top.playerName, sport: top.sport }),
    read: top.cardNumber.trim() ? `#${top.cardNumber.trim()}` : "",
    open: "set",
    cards: (top.setChoices ?? []).map((choice) => ({
      playerName: top.playerName,
      sport: top.sport,
      yearLabel: choice.yearLabel,
      setBrand: choice.setBrand,
      cardNumber: choice.cardNumber,
      ...(choice.otherBrand ? { otherBrand: true as const } : {}),
    })),
  };
}

/**
 * "Pick your card" never lists a row with no set. The scan's own card came out on top with its set
 * open, no set list of its own (setChoices), and other rows under it that do name a set (from sold
 * titles or the catalog): those rows are offered as choices, nothing preselected, in place of a
 * list led by a card with no set. Open beats wrong. Null when the top row names its set, or no
 * other row does.
 */
export function namedChoices(matches: readonly ScanMatch[]): ScanChoices | null {
  const top = matches[0];
  if (!top || top.grade || top.setBrand.trim() || !top.playerName.trim()) return null;
  const named = matches.filter((match) => match.setBrand.trim() && match.yearLabel.trim());
  if (named.length === 0) return null;
  return {
    player: top.playerName,
    readKey: readKeyOf({ playerName: top.playerName, sport: top.sport }),
    read: top.cardNumber.trim() ? `#${top.cardNumber.trim()}` : "",
    open: "set",
    cards: named.map((match) => ({
      playerName: match.playerName,
      sport: match.sport,
      yearLabel: match.yearLabel,
      setBrand: match.setBrand,
      cardNumber: match.cardNumber,
      ...(match.insertName ? { insertName: match.insertName } : {}),
      ...(match.otherBrand ? { otherBrand: true as const } : {}),
    })),
  };
}

/**
 * The rows "Pick your card" lists: every row names its set. A row with no set under a top row that
 * has one is left out. One row is not a list and is left as it is. A top row with no set is offered
 * as choices before this (checklistChoices, namedChoices); where it is not (offline, or no other
 * row names a set), it shows alone, its set open, and no list is shown.
 */
export function pickListRows<T extends Pick<ScanMatch, "setBrand">>(matches: readonly T[]): T[] {
  if (matches.length < 2) return [...matches];
  if (!matches[0].setBrand.trim()) return [matches[0]];
  return matches.filter((match) => match.setBrand.trim());
}

/** The lines a pick adds to the front, as a card prints them: "1985-86 TOPPS" and "#9". No # line for a set picked with its # open. */
function pickedLines(card: Pick<ClosestCard, "yearLabel" | "setBrand" | "cardNumber">): string[] {
  const set = `${card.yearLabel} ${card.setBrand}`.replace(/\s+/g, " ").trim().toUpperCase();
  const number = card.cardNumber.trim().toUpperCase();
  return number ? [set, `#${number}`] : [set];
}

/**
 * The collector picked their card from the choices: the same scan, read again as if the front
 * printed that card's year, set and card # (the way a picked version is read, session.ts). So the
 * checklist, the versions and the sold prices all run on the card they chose. A second pick
 * replaces the first.
 */
export function withPickedCard<T extends { lines: string[]; pickedLines?: string[] | null }>(capture: T, card: Pick<ClosestCard, "yearLabel" | "setBrand" | "cardNumber">): T {
  const before = capture.pickedLines ?? [];
  const lines = capture.lines.filter((line, index) => !(index >= capture.lines.length - before.length && before.includes(line)));
  const added = pickedLines(card);
  return { ...capture, lines: [...lines, ...added], pickedLines: added };
}

/**
 * What a read is filed under, so the next collector whose scan reads the same finds what this one
 * confirmed: the player and whatever of the year, set, card # and print run the scan read. Text
 * only, no photo, nothing about who scanned it. "" with no player.
 */
export function readKeyOf(read: { playerName: string; sport?: string; yearLabel?: string; setBrand?: string; cardNumber?: string; serialRun?: number | null }): string {
  const player = nameKey(read.playerName);
  if (!player) return "";
  const part = (text: string | undefined) => (text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return [player, part(read.sport), part(read.yearLabel), part(read.setBrand), part(read.cardNumber), read.serialRun ? String(read.serialRun) : ""].join("|").slice(0, 200);
}

/**
 * The scan read the player and nothing that names the card: its one match has a name and no year,
 * set or card #. The sheet treats it like no card found, and offers the player's cards to pick from.
 */
export function onlyPlayerRead(matches: readonly Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber">[]): boolean {
  return matches.length > 0 && matches.every((match) => Boolean(match.playerName.trim()) && !match.yearLabel.trim() && !match.setBrand.trim() && !match.cardNumber.trim());
}
