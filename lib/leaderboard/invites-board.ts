import { isReviewAccount } from "@/lib/test-accounts";
import { userHref } from "@/lib/social/user-href";
import { BRAND_PURPLE } from "@/lib/pwa/manifest";
import {
  isOfficialEntrant,
  isTestProfile,
  type BlockPair,
  type BoardProfile,
  type CandidateRow,
} from "./score";
import type { MonthWindow } from "./week";

/** One row of public.invites: an invite that was accepted. */
export type BoardInvite = {
  inviterId: string;
  inviteeId: string;
  createdAt: string;
};

/** The month's Invites board inside the shared snapshot. */
export type InvitesSlice = {
  start: string;
  end: string;
  /** "December". */
  label: string;
  /** "Jan 1". */
  resetLabel: string;
  rows: CandidateRow[];
};

/**
 * Left off the Invites board, as an inviter and as an invite: test and QA
 * accounts, the App Store review account, and a profile that no longer exists.
 */
function realCollector(profile: BoardProfile | undefined): profile is BoardProfile {
  return Boolean(profile) && !isTestProfile(profile!) && !isReviewAccount(profile!.username);
}

/**
 * Top inviters for one month. Each accepted invite is one point from the
 * invited collector, so the viewer's own blocks and mutes take their invites
 * off the count the same way they take a follower off Rising collectors.
 * Opt-in like the Value board: an inviter is shown only with "Show me on
 * leaderboards" on. The invited collector is counted, never named, so their
 * own switch does not matter. They do need a card: an invite counts once the
 * invited collector has added one.
 * The same hidden-account rules as the weekly boards: no test accounts, no
 * official or brand accounts, no pair that blocked each other.
 */
export function scoreInvites(input: {
  invites: readonly BoardInvite[];
  profiles: readonly BoardProfile[];
  blockPairs: readonly BlockPair[];
  /**
   * Profile ids with leaderboard_opt_in on ("Show me on leaderboards"), the
   * Value board's switch. Only these inviters are shown. It is off by default.
   */
  optedIn: ReadonlySet<string>;
  /**
   * Invited accounts that own at least one card. An invite counts only once
   * its collector has added a card, so a throwaway signup counts for nothing.
   */
  inviteesWithCard: ReadonlySet<string>;
  month: Pick<MonthWindow, "start" | "end">;
  now: Date;
}): CandidateRow[] {
  const profiles = new Map(input.profiles.map((profile) => [profile.id, profile]));
  const blocked = new Set(
    input.blockPairs.flatMap((pair) => [`${pair.blockerId}\0${pair.blockedId}`, `${pair.blockedId}\0${pair.blockerId}`]),
  );
  const start = input.month.start.getTime();
  const end = Math.min(input.month.end.getTime(), input.now.getTime() + 1);
  const byInviter = new Map<string, Set<string>>();
  const credited = new Set<string>();
  for (const invite of input.invites) {
    const { inviterId, inviteeId } = invite;
    if (!inviterId || !inviteeId || inviterId === inviteeId) continue;
    const at = Date.parse(invite.createdAt);
    if (!Number.isFinite(at) || at < start || at >= end) continue;
    // public.invites holds one row per invited account. A repeat never counts twice.
    if (credited.has(inviteeId)) continue;
    // Privacy first: nobody is shown as an inviter unless they asked to be on leaderboards.
    if (!input.optedIn.has(inviterId)) continue;
    const inviter = profiles.get(inviterId);
    if (!realCollector(inviter) || isOfficialEntrant(inviter)) continue;
    if (!realCollector(profiles.get(inviteeId))) continue;
    if (!input.inviteesWithCard.has(inviteeId)) continue;
    if (blocked.has(`${inviterId}\0${inviteeId}`)) continue;
    credited.add(inviteeId);
    const set = byInviter.get(inviterId) ?? new Set<string>();
    set.add(inviteeId);
    byInviter.set(inviterId, set);
  }

  const rows: CandidateRow[] = [];
  for (const [inviterId, invitees] of byInviter) {
    const profile = profiles.get(inviterId)!;
    const handle = profile.username.trim().replace(/^@/, "");
    rows.push({
      id: profile.id,
      userId: profile.id,
      title: profile.displayName.trim() || profile.username,
      subtitle: handle ? `@${handle}` : "",
      href: handle ? userHref(handle) : "/leaderboard",
      avatarUrl: profile.avatarUrl,
      accent: profile.accent || BRAND_PURPLE,
      contributions: [...invitees].sort().map((actorId) => ({ actorId, points: 1 })),
    });
  }
  return rows;
}
