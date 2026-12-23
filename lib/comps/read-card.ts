import { CHECKLIST_INDEX, loadChecklistFiles } from "@/lib/cards/checklist-load";
import { checklistPhrase, sameChecklistProduct, type ChecklistProduct } from "@/lib/cards/checklists";
import { sameSeason, type ProductRecord } from "@/lib/cards/product-data";
import { cardFacts, playerAtNumber } from "./checklist-facts";
import { withProductList } from "./known-run";
import { asLookupCard } from "./lookup-card";
import { normalizeCardNumber, type MatchCard } from "./match";

/** Most checklists one card reads: its own and the few products named after it. */
const MAX_FILES = 8;

type SavedCard = MatchCard & { insertName?: string | null };

/** The sport of a card saved without one (a public card's row has none): the one sport that has this set this year. */
function sportOf(card: Pick<MatchCard, "yearLabel" | "year" | "setBrand" | "sport">, index: typeof CHECKLIST_INDEX): string {
  const saved = (card.sport ?? "").trim();
  if (saved) return saved;
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  const sports = new Set(index.filter((entry) => sameChecklistProduct(entry, { yearLabel, setBrand: card.setBrand })).map((entry) => entry.sport));
  return sports.size === 1 ? [...sports][0] : "";
}

/** The card's own checklist and every product that year whose name is built on it, or it on theirs. */
export function checklistFilesNear(card: Pick<MatchCard, "yearLabel" | "year" | "setBrand" | "sport">, index = CHECKLIST_INDEX): string[] {
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  const phrase = checklistPhrase(card.setBrand);
  const sport = (card.sport ?? "").trim().toLowerCase();
  if (!yearLabel || !phrase || !sport) return [];
  const same = index.filter((entry) => entry.sport.toLowerCase() === sport && sameSeason(entry.yearLabel, yearLabel));
  const own = same.filter((entry) => checklistPhrase(entry.product) === phrase);
  if (own.length !== 1) return [];
  const near = same.filter((entry) => entry !== own[0] && (` ${checklistPhrase(entry.product)} `.includes(` ${phrase} `) || ` ${phrase} `.includes(` ${checklistPhrase(entry.product)} `)));
  // Too many to read them all (plain "Topps"): only the Update shares its inserts' names and titles. The set check keeps the rest apart.
  const read = near.length < MAX_FILES ? near : near.filter((entry) => checklistPhrase(entry.product) === `${phrase} update` || `${checklistPhrase(entry.product)} update` === phrase);
  return [own[0], ...read].map((entry) => entry.file);
}

/**
 * A pasted "2025-26 Topps ..." saved under 2026: a basketball or hockey season is two years, and the
 * owner's own words say which. Only when the saved year is that season's second one.
 */
function withSeason<T extends SavedCard>(card: T): T {
  if (!/^(?:basketball|hockey)$/i.test((card.sport ?? "").trim())) return card;
  const saved = (card.yearLabel ?? "").trim() || String(card.year || "");
  const season = /^((?:19|20)\d\d)[-\u2013](\d\d)\s/.exec(card.playerName.trim());
  if (!season || !/^\d{4}$/.test(saved)) return card;
  const first = Number(season[1]);
  if (Number(season[2]) !== (first + 1) % 100 || Number(saved) !== first + 1) return card;
  return { ...card, year: first, yearLabel: `${first}-${season[2]}` };
}

/**
 * The saved card as every price read uses it: the search, the match and each re-read of saved sales
 * go through here, so a sale counted once is counted everywhere. The saved card is never changed.
 * `complete` is false when a checklist it needs didn't load: don't save a refresh made without it.
 */
export async function readPriceCard<T extends SavedCard>(
  saved: T,
  products: readonly ProductRecord[] | null,
  load: (files: readonly string[]) => Promise<ChecklistProduct[]> = loadChecklistFiles,
): Promise<{ search: T; match: T; complete: boolean }> {
  const read = asLookupCard(withSeason(saved));
  const plain = { search: read, match: withProductList(read, products), complete: true };
  if (read.noNumber || !normalizeCardNumber(read.cardNumber)) return plain;
  const sport = sportOf(read, CHECKLIST_INDEX);
  const files = checklistFilesNear({ ...read, sport });
  const lists = files.length > 0 ? await load(files).catch(() => []) : [];
  // Every one of them or none: a list that didn't load could hold the player's other card.
  if (files.length === 0) return plain;
  if (lists.length !== files.length) return { ...plain, complete: false };
  const player = playerAtNumber(lists, { ...read, sport });
  const search = player ? { ...read, playerName: player } : read;
  const facts = cardFacts(lists, { ...search, sport }, `${saved.playerName} ${saved.insertName ?? ""}`);
  const match = withProductList(search, products);
  return { search, match: facts ? { ...match, facts } : match, complete: true };
}
