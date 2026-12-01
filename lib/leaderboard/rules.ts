/** Weeks and the reset countdown use this zone. */
export const LEADERBOARD_TIME_ZONE = "America/New_York";

/** Monday 00:00 through the following Monday 00:00, exclusive. Sunday 23:59 is inside. */
export const WEEK_START_WEEKDAY = 1;

/** Results stay Provisional until this weekday at 00:00 in LEADERBOARD_TIME_ZONE. Tuesday. */
export const FINAL_WEEKDAY = 2;

export const LEADERBOARD_TOP_LIMIT = 10;

/**
 * Podium places. A board with fewer ranked rows than this is thin: its real
 * rows still show, and open spots fill the rest of the podium.
 */
export const LEADERBOARD_MIN_ENTRIES = 3;

/** Replies and follows only count from accounts at least this many days old. */
export const ACTOR_MIN_AGE_DAYS = 1;

/** The actor also needs at least this many cards or this many posts. */
export const ACTOR_MIN_CONTENT = 1;

/** Shared read of the boards. Viewer rows are applied after this. */
export const LEADERBOARD_CACHE_SECONDS = 5 * 60;

export const LEADERBOARD_PATH = "/leaderboard";

export const LEADERBOARD_TITLE = "Leaderboard";

export const LEADERBOARD_DESCRIPTION =
  "This week's cards added, new followers, and card posts.";

export const LAST_WEEK_DESCRIPTION =
  "Last week's cards added, new followers, and card posts.";

/** Singular label when a row's score is exactly 1. */
export function scoreUnit(label: string, score: number): string {
  if (score !== 1) return label;
  if (label === "replies") return "reply";
  if (label === "new followers") return "new follower";
  if (label === "cards") return "card";
  if (label === "invites") return "invite";
  return label;
}

export const THIN_BOARD_TITLE = "Board fills up as collectors post and follow";

/** Ghost row for an empty podium place this week. */
export const OPEN_SPOT_LABEL = "Open spot";

/** The join step after the open-spot count, per board. */
export const OPEN_SPOTS_JOIN_LINE: Readonly<Record<string, string>> = {
  "most-cards-added": "Add a card to join.",
  "rising-collectors": "Find collectors to follow.",
  "top-card-post": "Post a card to join.",
  invites: "Invite a collector to join.",
};

/**
 * One row for a whole empty podium this week, in place of a ghost per place:
 * "3 open spots. Add a card to join."
 */
export function openSpotsLabel(count: number, boardId: string): string {
  const spots = count === 1 ? "1 open spot" : `${count} open spots`;
  return `${spots}. ${OPEN_SPOTS_JOIN_LINE[boardId] ?? OPEN_SPOTS_JOIN_LINE["top-card-post"]}`;
}

/** Ghost row for an empty podium place on a past week. No call to action. */
export const OPEN_SPOT_CLOSED_LABEL = "No one took this spot";

/** Who counts and when the week resets. Lives in the rules sheet, behind the info control. */
export const RULES_LINE = "Real collectors only · Resets Monday 12 AM ET";

export const RULES_SHEET_LABEL = "How the boards work";

export const PROVISIONAL_LABEL = "Provisional";

/**
 * A week after Tuesday 00:00 ET. Relabeled from "Final" because this build
 * does not store a frozen snapshot. The count is read again from current rows.
 */
export const FINAL_LABEL = "Closed";

export const CLOSED_NOTE =
  "Closed weeks are read from current records. They are not a stored freeze.";

export const BOARD_ERROR_TITLE = "Leaderboard didn't load";

export const BOARD_ERROR_DETAIL = "Check your connection and try again.";

export const THIS_WEEK_LABEL = "This week";

export const LAST_WEEK_LABEL = "Last week";

export const YOU_LABEL = "You";

/** Left off the boards. Everyone auto-follows this account. */
export const OFFICIAL_UPDATES_HANDLE = "slabholdupdates";

/** Most cards added: at most this many distinct cards per user per calendar day. */
export const DAILY_CARD_CAP = 25;

/**
 * Reserved id for the collection % gainers board. Another builder owns that
 * board. It is not in LEADERBOARD_TABS, so the page does not show it.
 */
export const VALUE_BOARD_ID = "value";

export type LeaderboardBoardId =
  | "top-card-post"
  | "rising-collectors"
  | "most-cards-added"
  | typeof VALUE_BOARD_ID;

/**
 * The Invites board. It runs by calendar month, not by week, so it is not in
 * LEADERBOARD_TABS: it has no Last week view, no weekly podium and no badge weeks.
 */
export const INVITES_BOARD_ID = "invites";

export type LeaderboardTab = {
  id: LeaderboardBoardId;
  label: string;
  scoreLabel: string;
  /** Plain-language rules. Built from the constants the scorer uses. */
  howTo: readonly string[];
};

export const TOP_CARD_LEAD = "Post a card. Replies from real collectors count.";

export const RISING_LEAD = "Get follows from real collectors this week.";

/** Empty Rising board on Last week. The this-week lead stays on the current board. */
export const RISING_LEAD_LAST_WEEK = "Get follows from real collectors last week.";

export const MOST_CARDS_LEAD = "Add cards with a real photo this week.";

export const MOST_CARDS_LEAD_LAST_WEEK = "Add cards with a real photo last week.";

export const DUPLICATE_CARD_RULE = "The same player, year, set, and parallel counts once.";

export const WEEK_POST_RULE = "Only a card post from this week counts.";

export const HIDDEN_REPLY_RULE = "Hidden or deleted replies do not count.";

export const HIDDEN_CARD_RULE = "Hidden or deleted cards do not count. Private cards count, and stay private.";

export const ONCE_PER_COLLECTOR_RULE = "Each collector counts once per post.";

export const REMOVED_FOLLOW_RULE =
  "A new follow counts while it is still in place. A follow that was removed does not count.";

export const BLOCK_PAIR_RULE = "People who blocked each other do not count.";

export function realCollectorRule(): string {
  const age = ACTOR_MIN_AGE_DAYS === 1 ? "a day" : `${ACTOR_MIN_AGE_DAYS} days`;
  return `A real collector has had an account for at least ${age} and has at least ${ACTOR_MIN_CONTENT} card or ${ACTOR_MIN_CONTENT} post.`;
}

export function testAccountRule(): string {
  return "Test accounts are left out.";
}

export function officialUpdatesRule(): string {
  return "Official Slabhold accounts are left off this board.";
}

export function dailyCardCapRule(): string {
  return `At most ${DAILY_CARD_CAP} cards a day count.`;
}

export const INVITES_LEAD = "Share your invite link. Each collector who joins and adds a card counts.";

export const INVITES_CARD_RULE = "An invite counts once the collector you invited adds their first card.";

/** The Value board's switch decides who is shown here too. Off until the owner turns it on. */
export const INVITES_OPT_IN_RULE =
  "Only collectors who turned on Show me on leaderboards in Settings appear. It is off until you turn it on.";

/** Under the Invites board, linking to the switch. */
export const INVITES_OPT_IN_NOTE = "Only collectors who turned on Show me on leaderboards appear here.";

export const INVITES_OPT_IN_HREF = "/settings/privacy";

/** The viewer's next step when they are not on the board: they may have invites and the switch off. */
export const INVITES_UNRANKED_STEP = "Turn on Show me on leaderboards in Settings, then share your invite link.";

export const INVITES_MONTH_RULE = "Counts invites accepted this month. Resets on the 1st, 12 AM ET.";

export const INVITES_ONCE_RULE = "Each collector counts once, for the person whose link they joined from.";

export function reviewAccountRule(): string {
  return "Test and review accounts are left out, as inviters and as invites.";
}

export type BoardCallToAction = {
  label: string;
  href: string;
  step: string;
};

/** One next step when the signed-in viewer is not on the board. */
export function boardCallToAction(
  boardId: string,
  week: "current" | "previous",
): BoardCallToAction {
  if (boardId === "most-cards-added") {
    return {
      label: "Add a card",
      href: "/cards/new",
      step: week === "previous" ? MOST_CARDS_LEAD_LAST_WEEK : "Add a card with a real photo.",
    };
  }
  if (boardId === INVITES_BOARD_ID) {
    return { label: "Invite a collector", href: "/settings/invite", step: INVITES_UNRANKED_STEP };
  }
  if (boardId === "rising-collectors") {
    return {
      label: "Find collectors to follow",
      href: "/search",
      step: week === "previous" ? RISING_LEAD_LAST_WEEK : RISING_LEAD,
    };
  }
  return {
    label: "Post a card",
    href: "/compose",
    step: TOP_CARD_LEAD,
  };
}

const SHARED_ACTOR_RULES = [realCollectorRule(), testAccountRule()] as const;

/**
 * Boards the page shows, in order. Append the Value board here when it is ready.
 * Leave VALUE_BOARD_ID out until then.
 */
export const LEADERBOARD_TABS: readonly LeaderboardTab[] = [
  {
    id: "top-card-post",
    label: "Top card post",
    scoreLabel: "replies",
    howTo: [
      TOP_CARD_LEAD,
      ONCE_PER_COLLECTOR_RULE,
      ...SHARED_ACTOR_RULES,
      "Your own replies do not count.",
      "Hidden or deleted posts and private cards do not count.",
      HIDDEN_REPLY_RULE,
      WEEK_POST_RULE,
      officialUpdatesRule(),
      BLOCK_PAIR_RULE,
    ],
  },
  {
    id: "rising-collectors",
    label: "Rising collectors",
    scoreLabel: "new followers",
    howTo: [
      RISING_LEAD,
      REMOVED_FOLLOW_RULE,
      ...SHARED_ACTOR_RULES,
      officialUpdatesRule(),
      BLOCK_PAIR_RULE,
    ],
  },
  {
    id: "most-cards-added",
    label: "Most cards added",
    scoreLabel: "cards",
    howTo: [
      MOST_CARDS_LEAD,
      DUPLICATE_CARD_RULE,
      dailyCardCapRule(),
      ...SHARED_ACTOR_RULES,
      officialUpdatesRule(),
      HIDDEN_CARD_RULE,
      BLOCK_PAIR_RULE,
    ],
  },
];

/** The monthly Invites board. Shown after the weekly boards, on This week only. */
export const INVITES_TAB: Omit<LeaderboardTab, "id"> & { id: typeof INVITES_BOARD_ID } = {
  id: INVITES_BOARD_ID,
  label: "Invites",
  scoreLabel: "invites",
  howTo: [
    INVITES_LEAD,
    INVITES_CARD_RULE,
    INVITES_OPT_IN_RULE,
    INVITES_ONCE_RULE,
    INVITES_MONTH_RULE,
    reviewAccountRule(),
    officialUpdatesRule(),
    BLOCK_PAIR_RULE,
  ],
};

/** The page stacks every board, in this order. The share card still uses LEADERBOARD_TABS[0]. */
export const LEADERBOARD_PAGE_ORDER: readonly LeaderboardBoardId[] = [
  "most-cards-added",
  "rising-collectors",
  "top-card-post",
];

export function leaderboardPageTabs(): LeaderboardTab[] {
  return LEADERBOARD_PAGE_ORDER.map((id) => leaderboardTab(id)).filter(
    (tab): tab is LeaderboardTab => tab !== null,
  );
}

export function leaderboardTab(id: string): LeaderboardTab | null {
  return LEADERBOARD_TABS.find((tab) => tab.id === id) ?? null;
}

export function leaderboardHref(week: "current" | "previous", boardId: string): string {
  const params = new URLSearchParams();
  if (week === "previous") params.set("week", "last");
  const first = LEADERBOARD_TABS[0]?.id;
  if (boardId && boardId !== first) params.set("board", boardId);
  const query = params.toString();
  return query ? `${LEADERBOARD_PATH}?${query}` : LEADERBOARD_PATH;
}

/** The board a `?board=` link asks to scroll to. Null without a known board. */
export function leaderboardFocus(board: string | undefined): string | null {
  if (board === INVITES_BOARD_ID) return INVITES_BOARD_ID;
  return leaderboardTab(board ?? "")?.id ?? null;
}

export function parseLeaderboardQuery(
  week: string | undefined,
  board: string | undefined,
): { week: "current" | "previous"; boardId: string } {
  const known = leaderboardTab(board ?? "");
  return {
    week: week === "last" ? "previous" : "current",
    boardId: known?.id ?? LEADERBOARD_TABS[0].id,
  };
}
