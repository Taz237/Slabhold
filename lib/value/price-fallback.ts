import { canonicalParallelName, parallelMatchKey } from "@/lib/cards/parallels";
import { normalizeCardNumber, setMatchPhrase } from "@/lib/comps/card-text";
import { money } from "@/lib/format";
import { userHref } from "@/lib/social/user-href";
import type { EbaySoldCard } from "@/lib/value/ebay-sold";
import {
  formatCardValueLabel,
  NOT_ENOUGH_SALES_LABEL,
  VALUE_UNAVAILABLE_LABEL,
} from "@/lib/value/format";
import { saleMarketplace } from "@/lib/value/last-sold-place";
import { saleSpan, salesCountLabel, type SaleSpan } from "@/lib/value/sale-span";
import type { CardValueResult, CardValueSale, CardValueSimilar } from "@/lib/value/types";

/** Below this, the median is not shown as the estimate. Matches the fair-price minimum. */
export const NORMAL_ESTIMATE_MIN_SALES = 3;

/**
 * One sale under this on an auto, a /99 or lower, or a 1/1 is not shown as the price.
 * Starting value. The team may change it.
 */
export const PREMIUM_SINGLE_SALE_FLOOR = 10;

export const NO_SALES_FOUND_LABEL = "No sales found yet";
/** The same thing, short enough for a tile at 390px. The card page's value box says it too. */
export const NO_SALES_YET_LABEL = "No sales yet";
export const SIMILAR_CARDS_LABEL = "Similar cards";

/** One year either side counts as a nearby release. Two years does not. */
export const NEARBY_YEAR_GAP = 1;

const RANGE_DASH = "\u2013";
const USERNAME = /^[a-z0-9_]{3,20}$/;

export type PriceSale = CardValueSale;

export type PriceRead =
  | { kind: "estimate"; text: string; isEstimate: true; showEbaySold: false }
  | {
      kind: "last_sale";
      text: string;
      isEstimate: false;
      showEbaySold: false;
      /** Set only when this sale's own record names a marketplace. */
      marketplace?: string;
    }
  | { kind: "range"; text: string; isEstimate: false; showEbaySold: false }
  | {
      kind: "none";
      text: typeof NO_SALES_FOUND_LABEL;
      isEstimate: false;
      showEbaySold: boolean;
    }
  | { kind: "status"; text: string; isEstimate: false; showEbaySold: false };

export type SimilarCandidate = {
  id: string;
  username?: string | null;
  ownerId?: string | null;
  playerName: string;
  year: number;
  yearLabel?: string | null;
  setBrand: string;
  cardNumber?: string | null;
  parallel?: string | null;
  grade?: string | null;
  sales: PriceSale[];
};

/** Card fields that mark a premium card. */
export type PremiumCardFields = {
  isAuto?: boolean | null;
  serialRun?: number | null;
};

type SubjectCard = {
  id?: string;
  playerName?: string | null;
  year?: number | null;
  yearLabel?: string | null;
  setBrand?: string | null;
  cardNumber?: string | null;
  parallel?: string | null;
  grade?: string | null;
};

let saleDayFormat: Intl.DateTimeFormat | null = null;

const OLD_SALE_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * "Oct 2" from an ISO timestamp. Null when the sale has no real date. With `now`, a sale from another
 * year that is over 90 days old names it: "Aug 12, 2026".
 */
export function saleDayLabel(iso: string | null | undefined, now?: number | Date): string | null {
  if (!iso) return null;
  const day = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  saleDayFormat ??= new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const label = saleDayFormat.format(date);
  if (now === undefined) return label;
  const today = new Date(now);
  const old = today.getTime() - date.getTime() > OLD_SALE_MS && today.getUTCFullYear() !== date.getUTCFullYear();
  return old ? `${label}, ${date.getUTCFullYear()}` : label;
}

function playerKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/[.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function gradeKey(grade: string | null | undefined): string {
  const text = (grade ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || text === "raw" || text === "ungraded" || text === "—") return "raw";
  return text;
}

function parallelKey(parallel: string | null | undefined): string {
  return parallelMatchKey(parallel || "Base") || "base";
}

function startYear(card: SubjectCard): number | null {
  const label = (card.yearLabel ?? "").trim() || String(card.year ?? "");
  const match = label.match(/^(\d{4})/);
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function numberKey(value: string | null | undefined): string {
  const number = normalizeCardNumber(value);
  if (!number || number === "—") return "";
  return number;
}

function samePlayer(a: SubjectCard, b: SubjectCard): boolean {
  const left = playerKey(a.playerName);
  const right = playerKey(b.playerName);
  return Boolean(left) && left === right;
}

function sameSet(a: SubjectCard, b: SubjectCard): boolean {
  const left = setMatchPhrase(a.setBrand ?? "");
  return Boolean(left) && left === setMatchPhrase(b.setBrand ?? "");
}

/** A cent. Anything smaller is not a price. */
const MIN_PRICE = 0.01;

function isPriced(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_PRICE;
}

function pricedSales(sales: readonly PriceSale[] | null | undefined): PriceSale[] {
  if (!sales) return [];
  return sales.filter((sale) => isPriced(sale.price));
}

function isPremiumCard(card: PremiumCardFields | null | undefined): boolean {
  if (card?.isAuto) return true;
  const run = card?.serialRun;
  return typeof run === "number" && Number.isFinite(run) && run >= 1 && run <= 99;
}

/**
 * False when one cheap sale is all that backs the price of an auto or a /99
 * or lower. That sale stays in the sold list. Only the headline price is held back.
 * Pass `sales` when the on-screen list is the source; otherwise the stored count is used.
 */
export function singleSaleTrusted(
  card: PremiumCardFields | null | undefined,
  value: Pick<CardValueResult, "nSales" | "median"> | null | undefined,
  sales?: readonly PriceSale[] | null,
): boolean {
  if (!isPremiumCard(card)) return true;
  let price: number | null = null;
  if (sales) {
    const priced = pricedSales(sales);
    if (priced.length === 1) price = priced[0].price;
  } else if (value?.nSales === 1 && isPriced(value.median)) {
    price = value.median;
  }
  return price == null || price >= PREMIUM_SINGLE_SALE_FLOOR;
}

function salesWord(count: number): string {
  return count === 1 ? "1 sale" : `${count} sales`;
}

export function rangeLabel(low: number, high: number, count: number): string {
  const floor = Math.min(low, high);
  const ceiling = Math.max(low, high);
  const sales = Math.max(1, count);
  if (!isPriced(floor) || !isPriced(ceiling) || floor === ceiling) {
    const price = isPriced(floor) ? floor : ceiling;
    if (sales <= 1) return `${money(price)} from 1 sale`;
    return `~${money(price)} from ${salesWord(sales)}`;
  }
  return `${money(floor)}${RANGE_DASH}${money(ceiling)} from ${salesWord(sales)}`;
}

export function lastSaleLabel(price: number, soldAt: string): string | null {
  const day = saleDayLabel(soldAt);
  if (!day) return null;
  return `Last sold ${money(price)} on ${day}`;
}

/**
 * A sold search is useful when it names a player and a year or a set.
 * A bare name is not a card, so the link stays hidden.
 */
export function ebaySoldLinkIsUseful(
  card: EbaySoldCard | null | undefined,
  href: string | null | undefined,
): boolean {
  if (!href) return false;
  const player = (card?.playerName ?? "").trim();
  if (player.length < 2) return false;
  const year = (card?.yearLabel ?? "").trim() || (card?.year ? String(card.year) : "");
  const set = (card?.setBrand ?? "").trim();
  return Boolean(year || set);
}

function estimate(text: string): PriceRead {
  return { kind: "estimate", text, isEstimate: true, showEbaySold: false };
}

function status(text: string): PriceRead {
  return { kind: "status", text, isEstimate: false, showEbaySold: false };
}

function none(card: EbaySoldCard | null | undefined, href: string | null | undefined): PriceRead {
  return {
    kind: "none",
    text: NO_SALES_FOUND_LABEL,
    isEstimate: false,
    showEbaySold: ebaySoldLinkIsUseful(card, href),
  };
}

type Relation = { reason: "grade" | "year"; rank: number };

/** Same player, year, set, number, parallel, and grade. Another copy of this card. */
export function isSameCardIdentity(subject: SubjectCard, other: SubjectCard): boolean {
  if (!samePlayer(subject, other) || !sameSet(subject, other)) return false;
  if (numberKey(subject.cardNumber) !== numberKey(other.cardNumber)) return false;
  if (parallelKey(subject.parallel) !== parallelKey(other.parallel)) return false;
  if (gradeKey(subject.grade) !== gradeKey(other.grade)) return false;
  const subjectYear = startYear(subject);
  const otherYear = startYear(other);
  return subjectYear != null && subjectYear === otherYear;
}

export function similarRelation(subject: SubjectCard, other: SubjectCard): Relation | null {
  if (subject.id && other.id && subject.id === other.id) return null;
  if (!samePlayer(subject, other) || !sameSet(subject, other)) return null;
  if (numberKey(subject.cardNumber) !== numberKey(other.cardNumber)) return null;

  const subjectYear = startYear(subject);
  const otherYear = startYear(other);
  if (subjectYear == null || otherYear == null) return null;
  const gap = Math.abs(subjectYear - otherYear);
  const parallelDiffers = parallelKey(subject.parallel) !== parallelKey(other.parallel);
  const gradeDiffers = gradeKey(subject.grade) !== gradeKey(other.grade);

  // Another parallel is another card. Its sales are never offered, in any year.
  if (parallelDiffers) return null;
  if (gap === 0 && gradeDiffers) return { reason: "grade", rank: 1 };
  if (gap === NEARBY_YEAR_GAP) return { reason: "year", rank: 3 };
  return null;
}

function displayParallel(card: SubjectCard): string {
  return canonicalParallelName(card.setBrand ?? "", card.parallel || "Base") || "Base";
}

function displayGrade(card: SubjectCard): string {
  const grade = (card.grade ?? "").trim();
  return grade || "Raw";
}

function yearText(card: SubjectCard): string {
  return (card.yearLabel ?? "").trim() || String(card.year ?? "");
}

function similarDetail(card: SubjectCard, reason: Relation["reason"]): string {
  const parallel = displayParallel(card);
  const grade = displayGrade(card);
  if (reason === "year") return [yearText(card), parallel, grade].filter(Boolean).join(" · ");
  return [parallel, grade].join(" · ");
}

function bucket(card: SubjectCard): string {
  return [yearText(card), parallelKey(card.parallel), gradeKey(card.grade)].join("|");
}

/**
 * Closest public cousin with sales: the same card in another grade, otherwise
 * the same card a year away. Always the same parallel.
 * The label names that cousin's grade and parallel, and links to it.
 */
export function pickSimilarOffer(
  subject: SubjectCard,
  candidates: readonly SimilarCandidate[],
): CardValueSimilar | null {
  const viable = [];
  for (const candidate of candidates) {
    const username = (candidate.username ?? "").trim().toLowerCase();
    if (!USERNAME.test(username)) continue;
    const prices = pricedSales(candidate.sales);
    if (!prices.length) continue;
    const relation = similarRelation(subject, candidate);
    if (!relation) continue;
    viable.push({ candidate, relation, prices, username });
  }
  if (!viable.length) return null;

  viable.sort(
    (a, b) => a.relation.rank - b.relation.rank || b.prices.length - a.prices.length,
  );
  const best = viable[0];
  const identity = bucket(best.candidate);
  const group = viable.filter(
    (item) => item.relation.rank === best.relation.rank && bucket(item.candidate) === identity,
  );
  const prices = group.flatMap((item) => item.prices.map((sale) => sale.price));
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const link = group.slice().sort((a, b) => b.prices.length - a.prices.length)[0];
  return {
    href: `${userHref(link.username)}/cards/${link.candidate.id}`,
    detail: similarDetail(best.candidate, best.relation.reason),
    priceText: rangeLabel(low, high, prices.length),
    reason: best.relation.reason,
  };
}

/** An offer saved before other parallels were ruled out is dropped here. */
function similarIsUsable(similar: CardValueSimilar | null | undefined): similar is CardValueSimilar {
  return Boolean(similar?.href && similar.detail && similar.reason !== "parallel");
}

function positiveAmount(value: number | null | undefined): number | null {
  return isPriced(value) ? value : null;
}

/** The stored, flag-filtered count. Extra rows from other copies do not count. */
function isNormalEstimate(
  value: CardValueResult,
): value is CardValueResult & { median: number } {
  return (
    (value.status === "ok" || value.status === "sample") &&
    value.nSales >= NORMAL_ESTIMATE_MIN_SALES &&
    typeof value.median === "number" &&
    Number.isFinite(value.median) &&
    value.median >= MIN_PRICE
  );
}

function storedCountRange(
  value: CardValueResult,
  card: PremiumCardFields | null | undefined,
): PriceRead | null {
  if (value.status !== "ok") return null;
  if (value.nSales < 1 || value.nSales >= NORMAL_ESTIMATE_MIN_SALES) return null;
  const mid = positiveAmount(value.median);
  if (mid == null) return null;
  if (value.nSales === 1) {
    if (!singleSaleTrusted(card, value)) return null;
    return {
      kind: "last_sale",
      text: `Last sold ${money(mid)}`,
      isEstimate: false,
      showEbaySold: false,
    };
  }
  const low = positiveAmount(value.low) ?? mid;
  const high = positiveAmount(value.high) ?? mid;
  return {
    kind: "range",
    text: rangeLabel(low, high, value.nSales),
    isEstimate: false,
    showEbaySold: false,
  };
}

/** Keep the dollar on one line and "from N sales" on the next if needed. */
export function splitFallbackLabel(text: string): string[] {
  const count = text.match(/^(.*\$.*) (from \d+ sales?)$/);
  if (count?.[1] && count[2]) return [count[1], count[2]];
  const last = text.match(/^(Last sold \$.*) (on .+)$/);
  if (last?.[1] && last[2]) return [last[1], last[2]];
  return [text];
}

/**
 * What to show when the normal estimate is not available.
 * Order: last sale (one dated sale), then a range from the few sales we have,
 * then "No sales found yet".
 * A lone cheap sale on a premium card is skipped (see singleSaleTrusted).
 * A fallback is never `isEstimate`.
 * Only this card's own sales are read. A similar card is not an input, so it
 * can never be the value on a tile, a chip, a preview or the card page.
 */
export function resolvePriceRead(input: {
  value?: CardValueResult | null;
  createdAt?: string | null;
  now?: number | Date;
  /** Pass the on-screen comps when they have loaded. Omit while they are still loading. */
  exactSales?: readonly PriceSale[] | null;
  ebayHref?: string | null;
  card?: (EbaySoldCard & PremiumCardFields) | null;
}): PriceRead {
  const value = input.value ?? null;
  if (value?.status === "unavailable" || value?.status === "stale") {
    return status(VALUE_UNAVAILABLE_LABEL);
  }
  if (value && isNormalEstimate(value)) {
    return estimate(money(value.median));
  }

  if (!value) {
    const early = formatCardValueLabel(null, {
      createdAt: input.createdAt,
      now: input.now,
    });
    if (early === "Value updating") return status(early);
  }

  const list = readSaleList(input);

  if (list && list.length === 1 && singleSaleTrusted(input.card, value, list)) {
    const day = saleDayLabel(list[0].soldAt, input.now ?? Date.now());
    const place = day ? saleMarketplace(list[0]) : null;
    return {
      kind: "last_sale",
      text: day ? `Last sold ${money(list[0].price)} on ${day}` : `Last sold ${money(list[0].price)}`,
      isEstimate: false,
      showEbaySold: false,
      ...(place ? { marketplace: place } : {}),
    };
  }

  if (list && list.length >= 2) {
    const prices = list.map((sale) => sale.price);
    return {
      kind: "range",
      text: rangeLabel(Math.min(...prices), Math.max(...prices), prices.length),
      isEstimate: false,
      showEbaySold: false,
    };
  }

  if (list === undefined && value) {
    const stored = storedCountRange(value, input.card);
    if (stored) return stored;
  }

  if (value?.status === "sample") return status(NOT_ENOUGH_SALES_LABEL);
  return none(input.card, input.ebayHref);
}

type PriceReadInput = Parameters<typeof resolvePriceRead>[0];

/**
 * The sales a fallback read (a last sale or a range) is built from: the
 * on-screen list when it has loaded, otherwise the stored exact sales.
 * resolvePriceRead and priceReadSpan both use it, so the count always matches.
 */
function readSaleList(input: PriceReadInput): PriceSale[] | undefined {
  if (input.exactSales !== undefined && input.exactSales !== null) return pricedSales(input.exactSales);
  const stored = input.value?.sales ? pricedSales(input.value.sales) : undefined;
  return stored && stored.length > 0 ? stored : undefined;
}

/**
 * How many sales a read stands on and when they sold (fix 10), from the same
 * sales the read was worked out from. Null when there is no price: the
 * no-sales words stand alone.
 *
 * An estimate is the stored count. Its dates come from the on-screen list
 * only when that list is exactly the sales priced (the card page prices the
 * list it shows); otherwise just the count, since the stored row keeps no dates.
 */
export function priceReadSpan(input: PriceReadInput, read: PriceRead = resolvePriceRead(input)): SaleSpan | null {
  if (read.kind === "estimate") {
    const count = input.value?.nSales ?? 0;
    if (count < 1) return null;
    const exact = input.exactSales;
    if (exact && exact.length === count) return saleSpan(exact);
    const stored = input.value?.sales;
    if (exact == null && stored && stored.length === count) return saleSpan(stored);
    return { count, first: null, last: null };
  }
  if (read.kind !== "last_sale" && read.kind !== "range") return null;
  const list = readSaleList(input);
  if (list && list.length > 0) return saleSpan(list);
  const count = input.value?.nSales ?? 0;
  return count >= 1 ? { count, first: null, last: null } : null;
}

/**
 * The card page's read. The value box and the Recent sales list both use it,
 * so they always describe the same sales. A similar card is never the value:
 * it comes back as `aside`, and only once this card's own list is in and empty.
 */
export function cardPagePrice(input: PriceReadInput & { similar?: CardValueSimilar | null }): {
  read: PriceRead;
  aside: CardValueSimilar | null;
} {
  const { similar: offered, ...own } = input;
  const read = resolvePriceRead(own);
  const similar = offered ?? input.value?.similar ?? null;
  const aside = read.kind === "none" && input.exactSales != null && similarIsUsable(similar) ? similar : null;
  return { read, aside };
}

/**
 * The short count a tile or chip shows under its price ("5 sales"), from the
 * same sales as the read. Empty with no price. The card page and the scanner
 * sheet show the full "5 sales, Sep 12 to Dec 1".
 */
export function tileSalesText(input: PriceReadInput, read: PriceRead = resolvePriceRead(input)): string {
  return salesCountLabel(priceReadSpan(input, read)?.count ?? 0);
}

/**
 * A tile's accessible name with its count: "Est. $412.00, 5 sales". Only an
 * estimate adds it; a last sale or a range already says how many sales.
 */
export function tileNameWithSales(name: string | null, read: PriceRead | null | undefined, sales: string): string | null {
  return name && sales && read?.kind === "estimate" ? `${name}, ${sales}` : name;
}

/**
 * One compact line for a feed chip, a collection tile or a preview: the same
 * read as the card page, with "No sales yet" where the card has no sales of its own.
 */
export function feedChipPrice(read: PriceRead): { text: string; showEbaySold: boolean } {
  return {
    text: read.kind === "none" ? NO_SALES_YET_LABEL : read.text,
    showEbaySold: read.showEbaySold,
  };
}

/**
 * "Last sold $38.00 on Dec 2" as a tile shows it: "$38 · Dec 2", so it fits a
 * 2-column tile at 390px. Whole dollars drop the cents. Null for anything
 * else, and for a sale with no day: a bare price would read as the value.
 */
export function shortLastSold(text: string): string | null {
  const last = text.match(/^Last sold (\$[\d,]+)(\.\d{2})? on (.+)$/);
  if (!last) return null;
  const cents = last[2] && last[2] !== ".00" ? last[2] : "";
  return `${last[1]}${cents} · ${last[3]}`;
}

/**
 * The full wording of a tile's price, for its accessible name: "Last sold
 * $38.00 on Dec 2". "Est." is prefixed only on the real estimate.
 */
export function tilePriceName(read: PriceRead, prefixEstimate = false): string {
  const chip = feedChipPrice(read).text;
  if (prefixEstimate && read.kind === "estimate") return `Est. ${chip}`;
  return chip;
}

/**
 * "$31.00–$80.00 from 2 sales" as a tile shows it: "$31–$80". The same price
 * twice, "~$55.50 from 2 sales", is "~$55.50". Null for anything else.
 */
export function shortRange(text: string): string | null {
  const range = text.match(/^(~?\$[\d,.]+(?:\u2013\$[\d,.]+)?) from \d+ sales?$/);
  return range ? wholeDollars(range[1]) : null;
}

/** "$412.00" is "$412" on a tile. Real cents stay: "$38.50". */
export function wholeDollars(text: string): string {
  return text.replace(/(\$[\d,]+)\.00(?!\d)/g, "$1");
}

/**
 * A read's text as a tile or a small preview shows it, so it fits a 2-column
 * tile at 390px: a dated last sale and a range cut short, and no ".00".
 * The card page, share text and accessible names keep the full wording.
 */
export function shortPriceText(kind: PriceRead["kind"], text: string): string {
  if (kind === "last_sale") return shortLastSold(text) ?? wholeDollars(text);
  if (kind === "range") return shortRange(text) ?? text;
  if (kind === "estimate") return wholeDollars(text);
  return text;
}

/** What a tile or a small preview shows. "Est." is prefixed only on the real estimate. */
export function tilePriceText(read: PriceRead, prefixEstimate = false): string {
  const short = shortPriceText(read.kind, feedChipPrice(read).text);
  if (prefixEstimate && read.kind === "estimate") return `Est. ${short}`;
  return short;
}
