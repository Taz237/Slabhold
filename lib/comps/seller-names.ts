import type { MatchCard } from "./match";

/**
 * A card as sellers write it. Our own lists and people's typing name things no title does:
 * "Concourse Zebra Prizms" sells as "Zebra Concourse" or "Zebra Prizm", and "Paniniprizm" as
 * "Panini Prizm". Used for the search and the title match only. The saved card, its page and its
 * price key (buildQueryKey) keep the saved words.
 */

/** Select prints its base cards in levels. The card number already says which one a card is in. */
const LEVELS: { name: string; saved: RegExp; title: RegExp }[] = [
  { name: "concourse", saved: /^concourse\b/i, title: /\bconcourse\b/i },
  { name: "premier", saved: /^premier(?:\s+level)?\b/i, title: /\bpremier\b(?!\s+league)/i },
  { name: "courtside", saved: /^courtside\b/i, title: /\bcourtside\b/i },
  { name: "club", saved: /^club\s+level\b/i, title: /\bclub\b/i },
  { name: "field", saved: /^field\s+level\b/i, title: /\bfield\b/i },
  { name: "suite", saved: /^suite\s+level\b/i, title: /\bsuite\b/i },
  { name: "diamond", saved: /^diamond\s+level\b/i, title: /\bdiamond\s+level\b/i },
  { name: "mezzanine", saved: /^mezzanine(?:\s+level)?\b/i, title: /\bmezzanine\b/i },
  { name: "terrace", saved: /^terrace(?:\s+level)?\b/i, title: /\bterrace\b/i },
];

const isSelect = (set: string) => /^(?:panini )?select\b/i.test(set);
const isOptic = (set: string) => /^(?:panini )?(?:donruss )?optic\b/i.test(set);
const isUpperDeck = (set: string) => /^upper deck\b/i.test(set);
/** Sets whose parallels are all "Prizms": the word says nothing about which one. Not Prizm Black, where every title already says "Black". */
const isPrizmFamily = (set: string) => isSelect(set) || /^(?:panini )?prizm\b(?! black)/i.test(set);

/** A set name with typing slips and list marks taken out: "Panini - Noir Basketball" is Panini Noir. */
export function plainSetName(setBrand: string): string {
  const text = setBrand
    .trim()
    .replace(/^panini(?=[a-z])/i, "Panini ")
    .replace(/^u\.\s?d\.?(?=\s)/i, "Upper Deck")
    .replace(/\s+[-–—x]\s+/gi, " ")
    .replace(/\s+/g, " ");
  // One product, two names on our Set list. Sellers write "Donruss Optic".
  if (/^(?:panini )?(?:donruss )?optic$/i.test(text)) return "Donruss Optic";
  // Its full name is on the box, not in the titles.
  if (/^topps bob ross\b/i.test(text)) return "Topps Bob Ross";
  // "Panini Impeccable Baseball" is Impeccable. "Topps Basketball" and "Panini Football" are the set's whole name.
  const short = text.replace(/(?<!\bof)\s+(?:basketball|football|baseball|hockey|soccer)$/i, "");
  return /^(?:panini|topps|bowman|donruss|panini donruss|upper deck|fleer|score|leaf|hoops|panini hoops|skybox)$/i.test(short) ? text : short;
}

/** A parallel's name with no list mark, level or "Prizms", and the level it named. */
export function plainParallelName(setBrand: string, parallel: string): { parallel: string; level: string | null } {
  let name = parallel.trim();
  let level: string | null = null;
  if (isSelect(setBrand)) {
    name = name.replace(/^set\s+-\s+/i, "");
    const found = LEVELS.find((item) => item.saved.test(name));
    const rest = found ? name.replace(found.saved, "").replace(/^[\s-]+/, "") : "";
    if (found && rest && !/^prizms?$/i.test(rest)) {
      level = found.name;
      name = rest;
    }
  }
  if (isPrizmFamily(setBrand)) {
    const rest = name.replace(/\bprizms?\b/gi, " ").replace(/\s+/g, " ").trim();
    if (rest) name = rest;
  }
  if (isOptic(setBrand) && /^(?:silver\s+holo|holo\s+silver)(?:\s+prizms?)?$/i.test(name)) name = "Holo";
  return { parallel: name.replace(/\bholo[\s-]+foil\b/gi, "Holofoil"), level };
}

export type SellerCard = MatchCard & {
  /** The Select level the saved parallel named: a title naming another level is another card. */
  level?: string | null;
  /**
   * The card's list prints this name twice, once with "Prizms" (2023-24 Select's Blue and Blue
   * Prizms are two cards): whether this card is the Prizms one. Null when the list has only one.
   */
  prizmsTwin?: boolean | null;
};

const SAYS_PRIZM = /\bprizms?\b/i;

function prizmsTwinOf(card: MatchCard, own: { parallel: string; level: string | null }): boolean | null {
  const saved = card.parallel ?? "";
  // Only for a name picked off our list: someone who typed "Blue" didn't say which.
  if (!own.level || !isSelect(card.setBrand)) return null;
  const isPrizms = SAYS_PRIZM.test(saved);
  const twin = (card.otherParallels ?? []).some((name) => SAYS_PRIZM.test(name) !== isPrizms && plainParallelName(card.setBrand, name).parallel.toLowerCase() === own.parallel.toLowerCase());
  return twin ? isPrizms : null;
}

/** The title is the other one of the two (prizmsTwin). */
export function titleIsPrizmsTwin(title: string, card: SellerCard): boolean {
  if (card.prizmsTwin == null) return false;
  const name = (card.parallel ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("[\\s-]+");
  if (new RegExp(`\\b${name}[\\s-]+prizms?\\b`, "i").test(title)) return !card.prizmsTwin;
  // Sellers leave "Prizm" out, so a bare "Blue" could be either. Beside the level it is the plain one.
  return card.prizmsTwin || !LEVELS.some((item) => item.name === card.level && item.title.test(title));
}

export function asSellersWrite(card: MatchCard): SellerCard {
  const setBrand = plainSetName(card.setBrand ?? "");
  const own = plainParallelName(setBrand, card.parallel ?? "");
  return {
    ...card,
    setBrand,
    ...(card.parallel ? { parallel: own.parallel } : {}),
    level: own.level,
    prizmsTwin: prizmsTwinOf({ ...card, setBrand }, own),
    ...(card.otherParallels ? { otherParallels: card.otherParallels.map((name) => plainParallelName(setBrand, name).parallel) } : {}),
  };
}

/** The title with the short forms and finish words that say nothing about this card put one way. */
export function titleForCard(title: string, card: Pick<MatchCard, "setBrand" | "parallel" | "cardNumber">): string {
  let text = title;
  if (isUpperDeck(card.setBrand)) text = spellUpperDeck(text, card.setBrand);
  // "Upper Deck UD Choice" keeps its own "UD".
  if (isUpperDeck(card.setBrand) && !/\bud\b/i.test(card.setBrand)) text = text.replace(/(?<![\w.])(?:u\.\s?d\.?|ud)(?=\s)/gi, "Upper Deck");
  if (/holofoil/i.test(card.parallel ?? "")) text = text.replace(/\bholo[\s-]+foil\b/gi, "Holofoil");
  // "Rising Stars" and "Dallas Stars" are not Select's Stars parallel.
  if (isSelect(card.setBrand)) text = text.replace(/\b(?:rising|dallas|all)[\s-]+stars?\b/gi, " ");
  // Bowman packs its chrome cards in the same boxes and numbers them BC-something (BCP, BCV): "Bowman
  // Chrome ... #BCV-76" is the Bowman card. The paper card (#41) is not: there "Chrome" is another card,
  // and so is a product that names itself (Mega Box, Inception).
  if (/^bowman$/i.test(card.setBrand.trim()) && /^#?BC[A-Z]*-?\d+$/i.test((card.cardNumber ?? "").trim()) && !/\b(?:mega(?:[\s-]*box)?|inception|university|sapphire|draft|mini)\b/i.test(text)) text = text.replace(/\bchrome\b/gi, " ");
  // "Select ... Dragon Scale Prizm" is the Dragon Scale, not the Prizm set. Only with Select in the title.
  const words = (card.parallel ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && word !== "base");
  if (words.length > 0 && isSelect(card.setBrand) && /\bselect\b/i.test(text)) {
    text = text.replace(new RegExp(`\\b(${words.join("[\\s-]+")})[\\s-]+prizms?\\b`, "gi"), "$1");
  }
  return text;
}

/** The short names sellers use for this one set, spelled out. */
function spellUpperDeck(title: string, setBrand: string): string {
  const short: [RegExp, RegExp, string][] = [
    [/\bo-?\s?pee/i, /\bo[\s.-]*p[\s.-]*c\b/gi, "O-Pee-Chee"],
    [/\bsp authentic\b/i, /\bspa\b/gi, "SP Authentic"],
    [/\bspx\b/i, /\bsp-x\b/gi, "SPx"],
    [/\bcollector'?s choice\b/i, /\bcc\b/gi, "Collector's Choice"],
  ];
  return short.reduce((text, [set, said, name]) => (set.test(setBrand) ? text.replace(said, name) : text), title);
}

/** Set words sellers leave off an Upper Deck: the Young Guns and the series are the flagship set itself. */
const UD_FLAGSHIP_WORDS = new Set("young guns series one two 1 2 star rookie rookies ud the collection hockey basketball football baseball".split(" "));

/** "Upper Deck LeBron #20" isn't the Upper Deck Reserve: the rest of the saved set's name has to be there. */
export function titleMissesUpperDeckSet(title: string, setBrand: string): boolean {
  if (!isUpperDeck(setBrand)) return false;
  const words = setBrand.toLowerCase().replace(/^upper deck\b/, "").split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !UD_FLAGSHIP_WORDS.has(word));
  return words.some((word) => !new RegExp(`\\b${word}\\b`, "i").test(title));
}

const PRIZM_BLACK_FROM = 2025;

/**
 * Other cards that read like this one. Prizm Black is its own set: "Prizm Black #33" is its base card,
 * not the Prizm set's Black. An Optic Pandora or a photo
 * variation is not the Holo.
 */
export function titleIsLookAlike(title: string, card: Pick<MatchCard, "setBrand" | "parallel" | "year" | "yearLabel">, printsOwnRun: boolean): boolean {
  const parallel = (card.parallel ?? "").toLowerCase().replace(/\bprizms?\b/g, "").trim();
  if (/\bblack\b/.test(parallel) && /^(?:panini )?prizm\b(?! black)/i.test(card.setBrand) && /\bprizm\s+black\b/i.test(title)) {
    // Its first year is 2025: from then on even a printed 1/1 could be the other set's.
    if ((Number((card.yearLabel ?? "").slice(0, 4)) || card.year) >= PRIZM_BLACK_FROM) return true;
    if (parallel === "black" && !printsOwnRun && !/\bblack\s+prizms?\b/i.test(title)) return true;
  }
  return isOptic(card.setBrand) && parallel === "holo" && /\b(?:pandora|variations?)\b/i.test(title);
}

/** "Zebra Prizm #20" with no "Select" and no level could be the Prizm set's own Zebra. Open beats wrong. */
export function titleMayBePrizmSet(title: string, setBrand: string): boolean {
  return isSelect(setBrand) && /\bprizms?\b/i.test(title) && !/\bselect\b/i.test(title) && !LEVELS.some((item) => item.title.test(title));
}

export function titleNamesOtherLevel(title: string, level: string | null | undefined): boolean {
  return Boolean(level) && LEVELS.some((item) => item.name !== level && item.title.test(title));
}
