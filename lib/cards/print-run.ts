import { tidyName } from "@/lib/cards/tidy-name";
import { parallelMatchKey } from "@/lib/cards/parallels";
import { ownershipMatchKey } from "@/lib/social/card-identity";
import { normInterest } from "@/lib/social/follow-rank";
import { isReviewAccount, isTestAccount } from "@/lib/test-accounts";
import { validRun } from "@/lib/cards/run-link";
import { userHref } from "@/lib/social/user-href";

/**
 * The Run: every copy of one numbered card that collectors here show publicly. A card out of 75 has
 * 75 slots; "16/75" fills slot 16. Any grade is the same run. Plain rows in, plain data out: only
 * public_cards rows are ever passed in, so a private card is never counted or hinted at.
 */

/** Slots are drawn one by one up to this run. A bigger one lists its copies without the grid. */
export const RUN_GRID_MAX = 250;

export type RunRow = {
  id: string;
  userId: string;
  playerName: string;
  sport: string;
  year: number;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  parallel: string;
  serialRun: number | null;
  serialNo: number | null;
  isAuto: boolean;
  isRelic: boolean;
  grade: string;
  imageUrl: string | null;
};

export type RunProfile = { id: string; username: string; displayName: string; avatarUrl: string | null; isTest: boolean };

export type RunCopy = {
  cardId: string;
  ownerId: string;
  href: string;
  /** Null when the owner hasn't said which number they hold. */
  serialNo: number | null;
  /** "16/75", or "/75". */
  label: string;
  grade: string;
  imageUrl: string | null;
  username: string;
  displayName: string;
  /** The card this page was opened from. */
  here: boolean;
};

export type CardRun = {
  cardId: string;
  username: string;
  title: string;
  detail: string;
  run: number;
  /** Different numbers shown here. Two people showing 16/75 is one number found. */
  found: number;
  copies: RunCopy[];
  /** Slot numbers with a copy, for the grid. Empty past RUN_GRID_MAX. */
  slots: { no: number; cardId: string | null }[];
};

const SEASON_IN_FRONT = /^((?:19|20)\d\d)(?:-\d\d)?\s+(?=\S)/;

/**
 * The same printed card: player, season, set, card #, parallel, auto, relic and run. The grade
 * doesn't matter. How people type it doesn't either: "V.J." is "VJ", "2025" is "2025-26", and the
 * card's own season typed into the set is dropped ("1989 Topps" on a 2024 card is an insert, and stays). An auto and the same card without one are two cards.
 */
function runKey(row: RunRow): string {
  const year = row.year || Number(row.yearLabel.slice(0, 4)) || 0;
  const set = row.setBrand.trim();
  const card = ownershipMatchKey({
    playerName: normInterest(row.playerName).replace(/\s+/g, "") || row.playerName,
    year,
    yearLabel: String(year || ""),
    setBrand: Number(SEASON_IN_FRONT.exec(set)?.[1]) === year ? set.replace(SEASON_IN_FRONT, "") : set,
    cardNumber: row.cardNumber,
    parallel: row.parallel,
  });
  return [card, row.sport.trim().toLowerCase(), row.isAuto, row.isRelic, row.serialRun ?? ""].join("|");
}

/** The page's card and every row that is the same card. */
export function rowsInRun(cardId: string, rows: readonly RunRow[]): RunRow[] {
  const anchor = rows.find((row) => row.id === cardId);
  if (!anchor) return [];
  // With no card # two different cards of one player could share a key, so only the card itself counts.
  if (!anchor.cardNumber.trim()) return [anchor];
  const key = runKey(anchor);
  return rows.filter((row) => row.id === cardId || runKey(row) === key);
}

export function buildRun(cardId: string, rows: readonly RunRow[], profiles: readonly RunProfile[]): CardRun | null {
  const anchor = rows.find((row) => row.id === cardId);
  if (!anchor || !validRun(anchor.serialRun)) return null;
  const run = anchor.serialRun;
  const people = new Map(profiles.map((profile) => [profile.id, profile]));
  let copies: RunCopy[] = [];
  for (const row of rowsInRun(cardId, rows)) {
    const owner = people.get(row.userId);
    const username = owner?.username.trim() ?? "";
    if (!owner || !username) continue;
    if (row.id !== cardId && (owner.isTest || isTestAccount(username) || isReviewAccount(username))) continue;
    // 80/75 is a typo, not a copy we can place.
    const serialNo = row.serialNo != null && Number.isInteger(row.serialNo) && row.serialNo >= 1 && row.serialNo <= run ? row.serialNo : null;
    copies.push({
      cardId: row.id,
      ownerId: row.userId,
      href: `${userHref(username)}/cards/${encodeURIComponent(row.id)}`,
      serialNo,
      label: serialNo == null ? `/${run}` : `${serialNo}/${run}`,
      grade: row.grade.trim() || "Raw",
      imageUrl: row.imageUrl,
      username,
      displayName: owner.displayName.trim() || username,
      here: row.id === cardId,
    });
  }
  const here = copies.find((copy) => copy.here);
  if (!here) return null;
  copies = oneOfEach(copies);
  copies.sort((a, b) => (a.serialNo ?? Infinity) - (b.serialNo ?? Infinity) || a.displayName.localeCompare(b.displayName));
  const base = parallelMatchKey(anchor.parallel) === "base";
  return {
    cardId,
    username: here.username,
    title: tidyName(anchor.playerName),
    detail: [`${anchor.yearLabel || anchor.year} ${anchor.setBrand}`.trim(), anchor.cardNumber.trim() ? `#${anchor.cardNumber.trim()}` : "", base ? "" : anchor.parallel.trim()].filter(Boolean).join(" · "),
    run,
    ...tally(copies, run),
  };
}

/** One person with 5/50 saved twice holds one card. The page's own row is the one kept. */
function oneOfEach(copies: readonly RunCopy[]): RunCopy[] {
  const same = (a: RunCopy, b: RunCopy) => a.serialNo != null && a.ownerId === b.ownerId && a.serialNo === b.serialNo;
  return copies.filter((copy, index) => copy.here || !copies.some((other, at) => same(copy, other) && (other.here || at < index)));
}

/** The copies, the slots they fill, and how many different numbers are found. */
function tally(copies: RunCopy[], run: number): Pick<CardRun, "found" | "copies" | "slots"> {
  const bySlot = new Map<number, string>();
  for (const copy of copies) {
    if (copy.serialNo != null && (!bySlot.has(copy.serialNo) || copy.here)) bySlot.set(copy.serialNo, copy.cardId);
  }
  return {
    found: bySlot.size,
    copies,
    slots: run <= RUN_GRID_MAX ? Array.from({ length: run }, (_, index) => ({ no: index + 1, cardId: bySlot.get(index + 1) ?? null })) : [],
  };
}

/** The run as this viewer sees it: nobody they blocked, counted or shown. The page's own card stays. */
export function runForViewer(run: CardRun, blockedIds: readonly string[]): CardRun {
  const blocked = new Set(blockedIds);
  const copies = run.copies.filter((copy) => copy.here || !blocked.has(copy.ownerId));
  return copies.length === run.copies.length ? run : { ...run, ...tally(copies, run.run) };
}
