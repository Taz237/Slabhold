import { isOfficialUpdatesAccount } from "@/lib/social/official-updates";
import { isBrandAccount } from "./brand-accounts";
import {
  BOARD_ERROR_DETAIL,
  BOARD_ERROR_TITLE,
  CLOSED_NOTE,
  OPEN_SPOT_CLOSED_LABEL,
  OPEN_SPOT_LABEL,
  openSpotsLabel,
  FINAL_LABEL,
  LAST_WEEK_LABEL,
  LAST_WEEK_DESCRIPTION,
  INVITES_BOARD_ID,
  INVITES_TAB,
  LEADERBOARD_DESCRIPTION,
  LEADERBOARD_MIN_ENTRIES,
  LEADERBOARD_TITLE,
  LEADERBOARD_TOP_LIMIT,
  PROVISIONAL_LABEL,
  RULES_LINE,
  THIS_WEEK_LABEL,
  YOU_LABEL,
  boardCallToAction,
  leaderboardHref,
  leaderboardPageTabs,
  scoreUnit,
} from "./rules";
import type { InvitesSlice } from "./invites-board";
import type { CandidateRow, Contribution, WeekBoards } from "./score";
import { emptySnapshot } from "./snapshot";
import { countdownTo, weekStanding } from "./week";

export type RankedEntry = {
  id: string;
  userId: string;
  rank: number;
  score: number;
  title: string;
  subtitle: string;
  href: string;
  avatarUrl: string | null;
  accent: string;
  scoreLabel: string;
  /** True when this user was not on the same board last week. */
  isNew: boolean;
  /**
   * Most cards added only: public photos of counted cards, newest first, at most 4.
   * rankBoard always sets it. Optional so hand-built sample rows can leave it out.
   */
  photos?: string[];
};

/** The entry one place ahead, or the runner-up when the viewer is #1. */
export type YouRival = {
  name: string;
  /** The rival's @handle, or their name when the row has no handle. */
  handle: string;
  /** Points behind the rival, or the lead when the viewer is #1. 0 when tied. */
  need: number;
  tied: boolean;
};

export type YouRow = {
  rank: number;
  score: number;
  title: string;
  subtitle: string;
  href: string;
  scoreLabel: string;
  label: string;
  gap: string;
  ctaLabel: string | null;
  ctaHref: string | null;
  /** Null below rank 10, when unranked, or at #1 with nobody second. */
  rival: YouRival | null;
  avatarUrl: string | null;
  accent: string;
};

export type LeaderboardWeekSlice = {
  start: string;
  end: string;
  finalAt: string;
  label: string;
  boards: WeekBoards;
};

export type LeaderboardSnapshot = {
  generatedAt: string;
  /** When the boards were scored. A cached snapshot can be older than a week's finalAt. */
  scoredAt: string;
  current: LeaderboardWeekSlice;
  previous: LeaderboardWeekSlice;
  /** This month's Invites board. Missing when its read failed: the page then leaves the board out. */
  invites?: InvitesSlice;
};

export type LeaderboardViewer = {
  userId: string | null;
  /** Accounts this viewer blocked or muted. Not part of the shared snapshot. */
  hiddenIds: readonly string[];
};

/** A podium place (rank 1 to 3) nobody holds yet. */
export type OpenSpot = {
  rank: number;
  title: string;
  ctaLabel: string | null;
  ctaHref: string | null;
};

/** Every open place on an empty board this week, as one row. */
export type OpenSpotsRow = {
  count: number;
  title: string;
  ctaLabel: string;
  ctaHref: string;
};

/** Places gained or lost against last week's top 10. */
export type RankMove = { direction: "up" | "down" | "same"; places: number };

export type BoardRow = RankedEntry & {
  /** This row belongs to the signed-in viewer. Matched by user id. */
  mine: boolean;
  /**
   * This week only, on the boards that rank people: the move from the user's
   * place in last week's top 10. Null when they had no place there. Never guessed.
   */
  move: RankMove | null;
};

export type LeaderboardBoard = {
  id: string;
  label: string;
  scoreLabel: string;
  /** Fewer than LEADERBOARD_MIN_ENTRIES ranked rows. */
  thin: boolean;
  focused: boolean;
  entries: BoardRow[];
  /** Fills podium places 1 to 3 that nobody holds. Never past rank 3. */
  ghosts: OpenSpot[];
  /** The ghosts above as one row when nobody is on the board this week. Null otherwise. */
  openRow: OpenSpotsRow | null;
  you: YouRow | null;
  /** The viewer's row at the bottom of the board. Null when signed out or already in the top 10. */
  yourSpot: YouRow | null;
  /** Last week's top 3, viewer-filtered. Only on a thin board this week; otherwise empty. */
  lastWeekTop: LastWeekRow[];
  /**
   * Set on a board that does not run by the page's week. The board shows it,
   * because the page header's dates and countdown are the week's.
   */
  period?: BoardPeriod;
};

/** "December" and "Resets Jan 1". */
export type BoardPeriod = { label: string; resets: string };

/** One of last week's top names, shown under a thin board's open spots. */
export type LastWeekRow = {
  rank: number;
  /** Clean handle for `/u/<username>`, or "" when the row has none. */
  username: string;
  displayName: string;
  avatarUrl: string | null;
  scoreText: string;
};

export type LeaderboardPageModel = {
  title: string;
  description: string;
  week: "current" | "previous";
  /** Board a `?board=` link scrolls to. */
  focusBoardId: string | null;
  weekLabel: string;
  standing: typeof PROVISIONAL_LABEL | typeof FINAL_LABEL;
  resetsAt: string;
  countdownLabel: string;
  /** The same countdown as parts, for the reset clock's first paint. */
  countdown: { days: number; hours: number; minutes: number; seconds: number };
  showCountdown: boolean;
  weekLinks: { id: "current" | "previous"; label: string; href: string; active: boolean }[];
  status: "ready" | "error";
  errorTitle: string;
  errorDetail: string;
  standingNote: string | null;
  /** Who counts and when the week resets. Shown in the rules sheet. */
  rulesLine: string;
  /** Each board's how-to lines from rules.ts, behind the info control. */
  rules: { id: string; label: string; lines: readonly string[] }[];
  viewerUserId: string | null;
  boards: LeaderboardBoard[];
};

function scoreOf(contributions: readonly Contribution[], hidden: ReadonlySet<string>): number {
  let total = 0;
  for (const row of contributions) {
    if (hidden.has(row.actorId)) continue;
    total += row.points;
  }
  return total;
}

function rivalHandle(entry: RankedEntry): string {
  const subtitle = entry.subtitle.trim();
  if (subtitle.startsWith("@")) return subtitle;
  const title = entry.title.trim().replace(/^@/, "");
  return title ? `@${title}` : "the next spot";
}

function rivalName(entry: RankedEntry, boardId: string): string {
  if (boardId === "top-card-post") return rivalHandle(entry);
  return entry.title.trim() || rivalHandle(entry);
}

function rivalFor(best: RankedEntry, ranked: readonly RankedEntry[], boardId: string): YouRival | null {
  if (best.rank > LEADERBOARD_TOP_LIMIT) return null;
  const other = best.rank === 1 ? ranked[1] : ranked[best.rank - 2];
  if (!other) return null;
  const need = Math.max(0, best.rank === 1 ? best.score - other.score : other.score - best.score);
  return { name: rivalName(other, boardId), handle: rivalHandle(other), need, tied: need === 0 };
}

function gapLine(need: number, scoreLabel: string, handle: string, reachTopTen: boolean): string {
  const unit = scoreUnit(scoreLabel, need);
  if (reachTopTen) return `${need} more ${unit} to reach the top 10`;
  return `${need} more ${unit} to pass ${handle}`;
}

function unrankedYou(boardId: string, week: "current" | "previous", scoreLabel: string): YouRow {
  const cta = boardCallToAction(boardId, week);
  if (week === "previous") {
    return {
      rank: 0,
      score: 0,
      title: "Not ranked",
      subtitle: "",
      href: cta.href,
      scoreLabel,
      label: "Your rank",
      gap: "Not on this board last week.",
      ctaLabel: null,
      ctaHref: null,
      rival: null,
      avatarUrl: null,
      accent: "",
    };
  }
  return {
    rank: 0,
    score: 0,
    title: "Not ranked",
    subtitle: "",
    href: cta.href,
    scoreLabel,
    label: "Your rank",
    gap: cta.step,
    ctaLabel: cta.label,
    ctaHref: cta.href,
    rival: null,
    avatarUrl: null,
    accent: "",
  };
}

export function rankBoard(
  rows: readonly CandidateRow[],
  hiddenIds: readonly string[],
  viewerId: string | null,
  scoreLabel: string,
  options?: { boardId?: string; week?: "current" | "previous" },
): { entries: RankedEntry[]; you: YouRow | null; thin: boolean } {
  const boardId = options?.boardId ?? "top-card-post";
  const week = options?.week ?? "current";
  const hidden = new Set(hiddenIds);
  if (viewerId) hidden.delete(viewerId);
  const ranked: RankedEntry[] = [];
  for (const row of rows) {
    if (hidden.has(row.userId)) continue;
    const score = scoreOf(row.contributions, hidden);
    if (score <= 0) continue;
    ranked.push({
      id: row.id,
      userId: row.userId,
      rank: 0,
      score,
      title: row.title,
      subtitle: row.subtitle,
      href: row.href,
      avatarUrl: row.avatarUrl,
      accent: row.accent,
      scoreLabel: scoreUnit(scoreLabel, score),
      isNew: false,
      photos: row.photos ?? [],
    });
  }
  ranked.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  ranked.forEach((row, index) => {
    row.rank = index + 1;
  });
  const youFor = (best: RankedEntry | null): YouRow | null => {
    if (!viewerId) return null;
    if (!best) return unrankedYou(boardId, week, scoreLabel);
    if (best.rank === 1) {
      return {
        rank: best.rank,
        score: best.score,
        title: best.title,
        subtitle: best.subtitle,
        href: best.href,
        scoreLabel: best.scoreLabel,
        label: `${YOU_LABEL}: #${best.rank}`,
        gap: "You're in the top spot",
        ctaLabel: null,
        ctaHref: null,
        rival: rivalFor(best, ranked, boardId),
        avatarUrl: best.avatarUrl,
        accent: best.accent,
      };
    }
    const reachTopTen = best.rank > LEADERBOARD_TOP_LIMIT;
    const ahead = reachTopTen ? ranked[LEADERBOARD_TOP_LIMIT - 1] : ranked[best.rank - 2];
    const need = ahead ? Math.max(1, ahead.score - best.score) : 1;
    return {
      rank: best.rank,
      score: best.score,
      title: best.title,
      subtitle: best.subtitle,
      href: best.href,
      scoreLabel: best.scoreLabel,
      label: `${YOU_LABEL}: #${best.rank}`,
      gap: ahead ? gapLine(need, scoreLabel, rivalHandle(ahead), reachTopTen) : "",
      ctaLabel: null,
      ctaHref: null,
      rival: rivalFor(best, ranked, boardId),
      avatarUrl: best.avatarUrl,
      accent: best.accent,
    };
  };
  const best = bestForViewer(ranked, viewerId);
  return {
    entries: ranked.slice(0, LEADERBOARD_TOP_LIMIT),
    you: youFor(best),
    thin: ranked.length < LEADERBOARD_MIN_ENTRIES,
  };
}

function bestForViewer(ranked: readonly RankedEntry[], viewerId: string | null): RankedEntry | null {
  if (!viewerId) return null;
  let best: RankedEntry | null = null;
  for (const row of ranked) {
    if (row.userId !== viewerId) continue;
    if (best == null || row.rank < best.rank) best = row;
  }
  return best;
}

/**
 * A row's move against last week's top 10. Post rows are new every week, so
 * Top card post has none. Null without a real place last week.
 */
export function rankMove(
  boardId: string,
  rank: number,
  userId: string,
  previousTop: readonly RankedEntry[],
): RankMove | null {
  if (boardId === "top-card-post") return null;
  const before = previousTop.find((entry) => entry.userId === userId);
  if (!before) return null;
  const places = before.rank - rank;
  if (places === 0) return { direction: "same", places: 0 };
  return { direction: places > 0 ? "up" : "down", places: Math.abs(places) };
}

/** Rows shown in the last-week preview. */
const LAST_WEEK_PREVIEW_LIMIT = 3;
const CLEAN_HANDLE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

function lastWeekRows(entries: readonly RankedEntry[], boardId: string): LastWeekRow[] {
  return entries.slice(0, LAST_WEEK_PREVIEW_LIMIT).map((entry) => {
    const handle = entry.subtitle.trim().replace(/^@/, "");
    const username = CLEAN_HANDLE.test(handle) ? handle : "";
    const title = entry.title.trim();
    // Top card post titles are card names, so that board leads with the handle.
    const displayName = boardId === "top-card-post" ? handle || title : title || handle;
    return {
      rank: entry.rank,
      username,
      displayName,
      avatarUrl: entry.avatarUrl,
      scoreText: `${entry.score} ${entry.scoreLabel}`,
    };
  });
}

function openSpots(filled: number, boardId: string, week: "current" | "previous"): OpenSpot[] {
  const cta = week === "current" ? boardCallToAction(boardId, week) : null;
  const spots: OpenSpot[] = [];
  for (let rank = filled + 1; rank <= LEADERBOARD_MIN_ENTRIES; rank += 1) {
    spots.push({
      rank,
      title: cta ? OPEN_SPOT_LABEL : OPEN_SPOT_CLOSED_LABEL,
      ctaLabel: cta?.label ?? null,
      ctaHref: cta?.href ?? null,
    });
  }
  return spots;
}

/**
 * An empty board this week draws its open places as one row:
 * "3 open spots. Add a card to join." Null once anyone is on the board, and
 * on past weeks.
 */
export function openSpotsRow(ghosts: readonly OpenSpot[], filled: number, boardId: string): OpenSpotsRow | null {
  if (filled > 0 || ghosts.length < 2) return null;
  const cta = ghosts[0];
  if (!cta.ctaHref || !cta.ctaLabel) return null;
  return {
    count: ghosts.length,
    title: openSpotsLabel(ghosts.length, boardId),
    ctaLabel: cta.ctaLabel,
    ctaHref: cta.ctaHref,
  };
}

/**
 * The month's Invites board for this viewer, or null when the snapshot has
 * none or the page is on Last week. Nobody is New and nobody moves: there is
 * no last month in the snapshot to compare with.
 */
export function invitesBoard(input: {
  slice: InvitesSlice | undefined;
  viewer: LeaderboardViewer;
  viewerHasSpot: boolean;
  week: "current" | "previous";
  focusBoardId: string | null;
}): LeaderboardBoard | null {
  if (!input.slice || input.week !== "current") return null;
  const viewerId = input.viewer.userId;
  const ranked = rankBoard(input.slice.rows, input.viewer.hiddenIds, viewerId, INVITES_TAB.scoreLabel, {
    boardId: INVITES_BOARD_ID,
    week: "current",
  });
  const entries = ranked.entries.map((entry) => ({
    ...entry,
    isNew: false,
    mine: viewerId != null && entry.userId === viewerId,
    move: null,
  }));
  const you = input.viewerHasSpot ? ranked.you : null;
  const ghosts = openSpots(entries.length, INVITES_BOARD_ID, "current");
  return {
    id: INVITES_BOARD_ID,
    label: INVITES_TAB.label,
    scoreLabel: INVITES_TAB.scoreLabel,
    thin: ranked.thin,
    focused: input.focusBoardId === INVITES_BOARD_ID,
    entries,
    ghosts,
    openRow: openSpotsRow(ghosts, entries.length, INVITES_BOARD_ID),
    you,
    yourSpot: entries.some((entry) => entry.mine) ? null : you,
    lastWeekTop: [],
    period: { label: input.slice.label, resets: `Resets ${input.slice.resetLabel}` },
  };
}

export function presentLeaderboard(input: {
  snapshot: LeaderboardSnapshot;
  viewer: LeaderboardViewer;
  week: "current" | "previous";
  focusBoardId: string | null;
  now: Date;
}): LeaderboardPageModel {
  const slice = input.week === "previous" ? input.snapshot.previous : input.snapshot.current;
  const standing = weekStanding(
    {
      start: new Date(slice.start),
      end: new Date(slice.end),
      finalAt: new Date(slice.finalAt),
      startDate: "",
      endDate: "",
      label: slice.label,
    },
    input.now,
  );
  const viewerId = input.viewer.userId;
  // Official and brand accounts are never ranked, so they get no Your spot bar.
  const viewerHasSpot = viewerId != null && !isOfficialUpdatesAccount(viewerId) && !isBrandAccount(viewerId);
  const tabs = leaderboardPageTabs();
  const boards = tabs.map((tab): LeaderboardBoard => {
    const ranked = rankBoard(slice.boards[tab.id]?.rows ?? [], input.viewer.hiddenIds, viewerId, tab.scoreLabel, {
      boardId: tab.id,
      week: input.week,
    });
    const priorUsers = new Set(
      input.week === "current"
        ? (input.snapshot.previous.boards[tab.id]?.rows ?? []).map((row) => row.userId)
        : [],
    );
    // Last week's top 10 as this viewer sees it. Empty on the Last week view.
    const previousTop =
      input.week === "current"
        ? rankBoard(input.snapshot.previous.boards[tab.id]?.rows ?? [], input.viewer.hiddenIds, viewerId, tab.scoreLabel, {
            boardId: tab.id,
            week: "previous",
          }).entries
        : [];
    const entries = ranked.entries.map((entry) => ({
      ...entry,
      isNew: input.week === "current" && !priorUsers.has(entry.userId),
      mine: viewerId != null && entry.userId === viewerId,
      move: rankMove(tab.id, entry.rank, entry.userId, previousTop),
    }));
    const onBoard = entries.some((entry) => entry.mine);
    const you = viewerHasSpot ? ranked.you : null;
    const lastWeekTop = ranked.thin ? lastWeekRows(previousTop, tab.id) : [];
    const ghosts = openSpots(entries.length, tab.id, input.week);
    return {
      id: tab.id,
      label: tab.label,
      scoreLabel: tab.scoreLabel,
      thin: ranked.thin,
      focused: tab.id === input.focusBoardId,
      entries,
      ghosts,
      openRow: openSpotsRow(ghosts, entries.length, tab.id),
      you,
      yourSpot: onBoard ? null : you,
      lastWeekTop,
    };
  });
  const countdown = countdownTo(new Date(input.snapshot.current.end), input.now);
  const invites = invitesBoard({
    slice: input.snapshot.invites,
    viewer: input.viewer,
    viewerHasSpot,
    week: input.week,
    focusBoardId: input.focusBoardId,
  });
  // The weekly boards keep their order rules. Invites always comes after them.
  const weekly = leadBoardFirst(boards, input.week).boards;
  const shown = invites ? [...weekly, invites] : weekly;
  return {
    boards: shown,

    title: LEADERBOARD_TITLE,
    description: input.week === "previous" ? LAST_WEEK_DESCRIPTION : LEADERBOARD_DESCRIPTION,
    week: input.week,
    focusBoardId: shown.some((board) => board.focused) ? input.focusBoardId : null,
    weekLabel: slice.label,
    standing,
    resetsAt: input.snapshot.current.end,
    countdownLabel: countdown.label,
    countdown: {
      days: countdown.days,
      hours: countdown.hours,
      minutes: countdown.minutes,
      seconds: countdown.seconds,
    },
    showCountdown: input.week === "current",
    weekLinks: [
      {
        id: "current",
        label: THIS_WEEK_LABEL,
        href: leaderboardHref("current", ""),
        active: input.week === "current",
      },
      {
        id: "previous",
        label: LAST_WEEK_LABEL,
        href: leaderboardHref("previous", ""),
        active: input.week === "previous",
      },
    ],
    status: "ready",
    errorTitle: "",
    errorDetail: "",
    standingNote: standing === FINAL_LABEL ? CLOSED_NOTE : null,
    rulesLine: RULES_LINE,
    rules: [...tabs, ...(invites ? [INVITES_TAB] : [])].map((tab) => ({
      id: tab.id,
      label: tab.label,
      lines: tab.howTo,
    })),
    viewerUserId: viewerId,
  };
}

/**
 * This week, when the first board in page order is empty, the board with the
 * most people moves to the front. Ties keep page order, and the rest keep
 * their order. Board ids and links do not change.
 */
export function leadBoardFirst(
  boards: readonly LeaderboardBoard[],
  week: "current" | "previous",
): { boards: LeaderboardBoard[] } {
  const list = [...boards];
  if (week !== "current" || list.length === 0 || list[0].entries.length > 0) return { boards: list };
  let lead = 0;
  list.forEach((board, index) => {
    if (board.entries.length > list[lead].entries.length) lead = index;
  });
  if (lead === 0) return { boards: list };
  const [busiest] = list.splice(lead, 1);
  return { boards: [busiest, ...list] };
}

/** Shown when the shared read or the viewer block list fails. Never an unfiltered board. */
export function unavailableLeaderboard(input: {
  week: "current" | "previous";
  focusBoardId: string | null;
  now: Date;
}): LeaderboardPageModel {
  const model = presentLeaderboard({
    snapshot: emptySnapshot(input.now),
    viewer: { userId: null, hiddenIds: [] },
    week: input.week,
    focusBoardId: null,
    now: input.now,
  });
  return {
    ...model,
    status: "error",
    errorTitle: BOARD_ERROR_TITLE,
    errorDetail: BOARD_ERROR_DETAIL,
    standingNote: null,
    boards: [],
  };
}
