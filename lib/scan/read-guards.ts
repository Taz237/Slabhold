import { teamsForCode } from "./team-codes";

/**
 * Two small guards for the raw-text reader (fix 14), on their own so raw-text.ts can use them
 * without loading the checklist code: a stat row is never a name, a season stamp is never a run.
 */

/** Stat headers a back's table prints across its top. */
const STAT_HEADERS = new Set([
  "g", "gp", "gs", "ab", "r", "h", "2b", "3b", "hr", "rbi", "sb", "cs", "bb", "so", "k", "avg", "obp", "slg", "ops", "war",
  "ip", "w", "l", "sv", "era", "whip", "cg", "sho", "er", "hbp", "tb", "ibb", "yds", "td", "tds", "int", "att", "cmp", "comp",
  "pct", "rec", "car", "ypc", "ypr", "ypa", "lng", "fum", "sk", "sacks", "tkl", "ff", "pts", "reb", "ast", "stl", "blk", "fg",
  "ft", "fga", "fgm", "fta", "ftm", "3pm", "3pa", "min", "mpg", "ppg", "rpg", "apg", "to", "pf", "pim", "pm", "ppp", "gwg",
  "sog", "toi", "gaa", "sv%", "tot", "totals", "mlb", "nfl", "nba", "nhl", "al", "nl", "afc", "nfc", "yr", "yrs", "club", "team",
]);

/**
 * A line a back's stat table printed, not a person: mostly digits, or mostly stat headers and
 * team abbreviations ("OBP SLG OPS", "NYM TOT", "COL 151 .289"). Never a player's name.
 */
export function statLineName(line: string): boolean {
  const text = line.trim();
  if (!text) return false;
  const chars = text.replace(/\s+/g, "");
  const digits = (chars.match(/[0-9.%]/g) ?? []).length;
  if (digits * 2 >= chars.length) return true;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const statty = words.filter((word) => {
    const plain = word.toLowerCase().replace(/[^a-z0-9%]/g, "");
    return STAT_HEADERS.has(plain) || /^\d[\d.,]*$/.test(plain) || (word === word.toUpperCase() && plain.length <= 3 && teamsForCode(word).length > 0);
  }).length;
  // Every word of a short line ("NYM TOT"), two in three of a longer one: "AB WRIGHT" is still a name.
  return words.length <= 2 ? statty === words.length : statty * 3 >= words.length * 2;
}

/**
 * A season printed the way basketball and hockey cards stamp it: "2025/26", "25/26", "2025" then
 * "/26". Never a print run: the second number is the year after the first.
 */
export function seasonStamp(first: string, run: string): boolean {
  if (!/^\d{2}(?:\d{2})?$/.test(first) || !/^\d{2}$/.test(run)) return false;
  const start = Number(first.slice(-2));
  return (start + 1) % 100 === Number(run) && (first.length === 4 ? /^(?:19|20)\d{2}$/.test(first) : true);
}
