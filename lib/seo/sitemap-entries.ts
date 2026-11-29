import type { MetadataRoute } from "next";
import { userHref } from "@/lib/social/user-href";
import {
  isReviewAccount,
  isTestAccount,
  KEPT_ACCOUNT_HANDLES,
  normalizeAccountHandle,
} from "@/lib/test-accounts";
import { sitemapExcludesPlayer } from "./sitemap-exclude";
import { sitemapPlayerHref } from "./sitemap-player";

/** Most URLs the sitemap ever lists. */
export const SITEMAP_URL_LIMIT = 5000;

const PAGE_SIZE = 1000;

export type SitemapProfile = {
  id: string;
  username: string;
  /** profiles.is_test. Missing when the column is not there yet. */
  isTest?: boolean;
};

export type SitemapCard = {
  id: string;
  userId: string;
  /** public_cards.is_public. Anything but true keeps the card out. */
  isPublic: boolean | null;
  updatedAt: string | null;
  /** public_cards.player and sport. Used for the player page link. */
  player?: string | null;
  sport?: string | null;
};

export type SitemapSource = {
  profiles: SitemapProfile[];
  cards: SitemapCard[];
  /** User ids with at least one post a logged-out visitor can read. */
  postAuthorIds: string[];
};

/**
 * Lowercase handle for a /u/ path, or null. Reserved names are fine here:
 * the official accounts use them. Only the shape is checked.
 */
function sitemapHandle(username: string): string | null {
  const handle = normalizeAccountHandle(username);
  return /^[a-z0-9_.-]{1,40}$/.test(handle) ? handle : null;
}

/**
 * Test, QA and review accounts stay out of search, along with their cards.
 * Official accounts (KEPT_ACCOUNT_HANDLES) are always listed.
 */
function officialAccount(username: string): boolean {
  return (KEPT_ACCOUNT_HANDLES as readonly string[]).includes(normalizeAccountHandle(username));
}

function hiddenAccount(profile: SitemapProfile): boolean {
  const handle = normalizeAccountHandle(profile.username);
  if (officialAccount(handle)) return false;
  if (profile.isTest === true) return true;
  return isTestAccount(handle) || isReviewAccount(handle);
}

function lastModified(value: string | null): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Landing and leaderboard, then profiles, public collections, player pages
 * and public cards. A card is listed only when it is marked public and its
 * owner is a known account that is not a test or review account. A profile
 * is listed only when it has a public card or a public post; the official
 * accounts are always listed. A player page
 * is listed only when a listed card is of that player and the name looks
 * like a real player (sitemap-player.ts).
 */
export function buildSitemapEntries(input: {
  origin: string;
  profiles: readonly SitemapProfile[];
  cards: readonly SitemapCard[];
  postAuthorIds?: readonly string[];
  limit?: number;
}): MetadataRoute.Sitemap {
  const limit = input.limit ?? SITEMAP_URL_LIMIT;
  const origin = input.origin.replace(/\/$/, "");

  const owners = new Map<string, string>();
  for (const profile of input.profiles) {
    const handle = sitemapHandle(profile.username);
    if (!profile.id || !handle || hiddenAccount(profile)) continue;
    owners.set(profile.id, handle);
  }

  // Any public card or public post makes the profile worth listing.
  const active = new Set<string>(input.postAuthorIds ?? []);
  for (const card of input.cards) {
    if (card.isPublic === true && card.id) active.add(card.userId);
  }

  const seenCards = new Set<string>();
  const cards = input.cards.filter((card) => {
    if (card.isPublic !== true || !card.id || !owners.has(card.userId)) return false;
    if (sitemapExcludesPlayer(card.player)) return false;
    if (seenCards.has(card.id)) return false;
    seenCards.add(card.id);
    return true;
  });
  const withCards = new Set(cards.map((card) => card.userId));

  const entries: MetadataRoute.Sitemap = [
    { url: `${origin}/`, changeFrequency: "daily", priority: 1 },
    { url: `${origin}/leaderboard`, changeFrequency: "daily", priority: 0.8 },
  ];
  for (const [id, handle] of owners) {
    if (!active.has(id) && !officialAccount(handle)) continue;
    entries.push({ url: `${origin}${userHref(handle)}`, changeFrequency: "daily", priority: 0.6 });
  }
  for (const [id, handle] of owners) {
    if (!withCards.has(id)) continue;
    entries.push({
      url: `${origin}${userHref(handle)}/collection`,
      changeFrequency: "daily",
      priority: 0.6,
    });
  }
  const players = new Set<string>();
  for (const card of cards) {
    const href = sitemapPlayerHref(card.player, card.sport);
    if (!href || players.has(href)) continue;
    players.add(href);
    entries.push({ url: `${origin}${href}`, changeFrequency: "daily", priority: 0.7 });
  }
  for (const card of cards) {
    const handle = owners.get(card.userId);
    if (!handle) continue;
    entries.push({
      url: `${origin}${userHref(handle)}/cards/${encodeURIComponent(card.id)}`,
      lastModified: lastModified(card.updatedAt),
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }
  return entries.slice(0, Math.max(0, limit));
}

type Row = Record<string, unknown>;
type ReadResult = { data: Row[] | null; error: { message: string } | null };

type SitemapQuery = {
  select(columns: string): SitemapQuery;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): SitemapQuery;
  range(from: number, to: number): PromiseLike<ReadResult>;
};

export type SitemapClient = { from(table: string): SitemapQuery };

/** Reads up to `max` rows a page at a time. Throws on a read error. */
async function readPaged(
  client: SitemapClient,
  table: string,
  columns: string,
  orderBy: string,
  max: number,
): Promise<Row[]> {
  const rows: Row[] = [];
  while (rows.length < max) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .order(orderBy, { ascending: false, nullsFirst: false })
      .range(rows.length, Math.min(rows.length + PAGE_SIZE, max) - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** An older database without profiles.is_test reads handles only. */
async function readProfiles(client: SitemapClient, max: number): Promise<Row[]> {
  try {
    return await readPaged(client, "profiles", "id, username, is_test", "created_at", max);
  } catch (error) {
    if (!/is_test/i.test(error instanceof Error ? error.message : "")) throw error;
    return readPaged(client, "profiles", "id, username", "created_at", max);
  }
}

/** Most post rows read to find who has a public post. */
const POST_ROW_LIMIT = 20000;

/** Authors of posts a logged-out visitor can read. A failed read is no authors, not an error. */
async function readPostAuthors(client: SitemapClient): Promise<string[]> {
  try {
    const rows = await readPaged(client, "posts", "user_id", "created_at", POST_ROW_LIMIT);
    return [...new Set(rows.map((row) => text(row.user_id)).filter(Boolean))];
  } catch (error) {
    console.warn("[sitemap] post read failed:", error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Profiles, public cards and post authors, read as a logged-out visitor. Cards come only
 * from the public_cards view, which never holds a private card. Any failure
 * returns nothing, so the sitemap falls back to the fixed pages.
 */
export async function readSitemapSource(
  client: SitemapClient | null,
  max = SITEMAP_URL_LIMIT,
): Promise<SitemapSource> {
  if (!client) return { profiles: [], cards: [], postAuthorIds: [] };
  try {
    const [postAuthorIds, profileRows, cardRows] = await Promise.all([
      readPostAuthors(client),
      readProfiles(client, max),
      readPaged(client, "public_cards", "id, user_id, is_public, updated_at, player, sport", "updated_at", max),
    ]);
    return {
      postAuthorIds,
      profiles: profileRows
        .map((row) => ({ id: text(row.id), username: text(row.username), isTest: row.is_test === true }))
        .filter((profile) => profile.id && profile.username),
      cards: cardRows
        .map((row) => ({
          id: text(row.id),
          userId: text(row.user_id),
          isPublic: typeof row.is_public === "boolean" ? row.is_public : null,
          updatedAt: text(row.updated_at) || null,
          player: text(row.player) || null,
          sport: text(row.sport) || null,
        }))
        .filter((card) => card.id && card.userId),
    };
  } catch (error) {
    console.warn("[sitemap] read failed:", error instanceof Error ? error.message : error);
    return { profiles: [], cards: [], postAuthorIds: [] };
  }
}
