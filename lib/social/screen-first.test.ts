import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { emptyInboxCursors } from "./inbox-pages";
import { applyScreenFirst, cursorsAfterScreenFirst, loadScreenFirst, readScreenFirst, screenFirstFor, type ScreenFirstRead } from "./screen-first";
import { isScreenFirstPath } from "./screen-first-path";
import type { DirectMessage, Profile, SocialSnapshot } from "./types";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const PARTNER = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

type Call = { table: string; ops: string[] };

/** Records every table and rpc read, and answers each from `rows`. */
function fakeClient(options: { session: boolean; hidden?: string[]; rows?: (call: Call) => unknown[] }) {
  const calls: Call[] = [];
  const rpcs: string[] = [];
  const signals: AbortSignal[] = [];
  const rows = options.rows ?? (() => []);
  const supabase = {
    auth: {
      getSession: async () => ({
        data: { session: options.session ? { user: { id: VIEWER, email: "viewer@example.com" } } : null },
      }),
    },
    rpc: (name: string) => {
      rpcs.push(name);
      const answer = {
        abortSignal(signal: AbortSignal) {
          signals.push(signal);
          return answer;
        },
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: options.hidden ?? [], error: null }).then(resolve),
      };
      return answer;
    },
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_target, key) {
            if (key === "then") {
              return (resolve: (value: unknown) => unknown) =>
                Promise.resolve({ data: rows(call), error: null }).then(resolve);
            }
            return (...args: unknown[]) => {
              if (key === "abortSignal") signals.push(args[0] as AbortSignal);
              call.ops.push(`${String(key)}:${args.map((arg) => (typeof arg === "object" ? JSON.stringify(arg) : String(arg))).join(":")}`);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  } as unknown as SupabaseClient;
  return { supabase, calls, rpcs, signals };
}

const profileRow = (id: string, username: string) => ({
  id,
  username,
  display_name: username,
  bio: null,
  avatar_url: null,
  cover_url: null,
  accent: null,
  created_at: "2026-10-01T00:00:00.000Z",
});

const messageRow = (id: string, minute: number, from = PARTNER, to = VIEWER) => ({
  id,
  sender_id: from,
  receiver_id: to,
  content: `message ${id}`,
  created_at: `2026-12-08T09:${String(minute).padStart(2, "0")}:00.000Z`,
  read: true,
});

function rows(call: Call): unknown[] {
  if (call.table === "profiles") {
    // The fake ignores filters: answer by what was asked for.
    const asked = call.ops.join(" ");
    const out = [];
    if (asked.includes(VIEWER)) out.push(profileRow(VIEWER, "viewer"));
    if (asked.includes("partner")) out.push(profileRow(PARTNER, "partner"));
    return out;
  }
  if (call.table === "messages") return [messageRow("m2", 2, VIEWER, PARTNER), messageRow("m1", 1)];
  if (call.table === "follows") return [{ follower_id: VIEWER, following_id: PARTNER, created_at: "2026-11-01T00:00:00.000Z" }];
  return [];
}

function profile(id: string, username: string): Profile {
  return {
    id,
    email: "",
    username,
    displayName: username,
    bio: "",
    avatarDataUrl: null,
    coverDataUrl: null,
    accent: "#7c5cff",
    createdAt: "2026-10-01T00:00:00.000Z",
    pinnedPostId: null,
  };
}

function message(id: string, minute: number, senderId = PARTNER, receiverId = VIEWER): DirectMessage {
  return {
    id,
    senderId,
    receiverId,
    content: id,
    createdAt: `2026-12-08T09:${String(minute).padStart(2, "0")}:00.000Z`,
    read: true,
  } as DirectMessage;
}

const empty: SocialSnapshot = {
  user: null,
  profiles: [],
  posts: [],
  follows: [],
  likes: [],
  reposts: [],
  comments: [],
  notifications: [],
  messages: [],
  publicCards: [],
};

describe("which screens read their own first screen", () => {
  it("is a message thread, your profile and someone's profile", () => {
    assert.deepEqual(screenFirstFor("/messages/partner"), { screen: "thread", username: "partner" });
    assert.deepEqual(screenFirstFor("/profile"), { screen: "profile", username: null });
    assert.deepEqual(screenFirstFor("/u/partner"), { screen: "profile", username: "partner" });
    assert.deepEqual(screenFirstFor("/u/Part%20ner/"), { screen: "profile", username: "Part ner" });
  });

  it("is no other screen, and none of their sub-pages", () => {
    for (const path of ["/", "/messages", "/notifications", "/u/partner/cards", "/u/partner/followers", "/profile/following", "/messages/partner/x", "/posts/1", "/u/%E0%A4%A"]) {
      assert.equal(screenFirstFor(path), null, path);
    }
  });

  it("is asked on the first load by a check that agrees with it", () => {
    for (const path of ["/messages/partner", "/profile", "/profile/", "/u/partner", "/u/Part%20ner/"]) {
      assert.equal(isScreenFirstPath(path), true, path);
    }
    for (const path of ["/", "/messages", "/messages/", "/notifications", "/u/partner/cards", "/profile/following", "/messages/partner/x", "/posts/1", "/u"]) {
      assert.equal(isScreenFirstPath(path), false, path);
    }
  });
});

describe("the first read of a message thread", () => {
  it("reads the viewer, the partner and the thread's newest page, and nothing from the feed", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: true, rows });
    const loaded = await loadScreenFirst(supabase, { screen: "thread", username: "partner" });
    assert.ok(loaded);
    assert.equal(loaded.user?.id, VIEWER);
    assert.deepEqual(loaded.profiles.map((person) => person.id).sort(), [VIEWER, PARTNER]);
    assert.equal(loaded.thread?.partnerId, PARTNER);
    assert.deepEqual(loaded.thread?.page.rows.map((row) => row.id), ["m1", "m2"]);
    assert.deepEqual([...new Set(calls.map((call) => call.table))].sort(), ["messages", "profiles"]);
    assert.deepEqual(rpcs, ["hidden_author_ids"]);
  });

  it("asks for that one thread, not the whole inbox", async () => {
    const { supabase, calls } = fakeClient({ session: true, rows });
    await loadScreenFirst(supabase, { screen: "thread", username: "partner" });
    const thread = calls.find((call) => call.table === "messages");
    assert.ok(thread?.ops.some((op) => op.startsWith("or:and(") && op.includes(PARTNER) && op.includes(VIEWER)));
  });

  it("reads nothing for a visitor", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: false, rows });
    assert.equal(await loadScreenFirst(supabase, { screen: "thread", username: "partner" }), null);
    assert.deepEqual(calls, []);
    assert.deepEqual(rpcs, []);
  });

  it("steps aside for someone hidden from the viewer, a missing partner, or a thread with yourself: the full load answers those", async () => {
    const hidden = fakeClient({ session: true, hidden: [PARTNER], rows });
    assert.equal(await loadScreenFirst(hidden.supabase, { screen: "thread", username: "partner" }), null);
    assert.ok(!hidden.calls.some((call) => call.table === "messages"));
    const missing = fakeClient({ session: true, rows });
    assert.equal(await loadScreenFirst(missing.supabase, { screen: "thread", username: "nobody" }), null);
    const self = fakeClient({ session: true, rows });
    assert.equal(await loadScreenFirst(self.supabase, { screen: "thread", username: "viewer" }), null);
  });
});

describe("the first read of a profile", () => {
  it("someone else's: the viewer, that person, and whether the viewer follows them", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: true, rows });
    const loaded = await loadScreenFirst(supabase, { screen: "profile", username: "@Partner" });
    assert.ok(loaded);
    assert.equal(loaded.user?.id, VIEWER);
    assert.equal(loaded.followsFor, PARTNER);
    assert.deepEqual(loaded.follows, [{ followerId: VIEWER, followingId: PARTNER, createdAt: "2026-11-01T00:00:00.000Z" }]);
    assert.equal(loaded.thread, null);
    assert.deepEqual([...new Set(calls.map((call) => call.table))].sort(), ["follows", "profiles"]);
    const edge = calls.find((call) => call.table === "follows");
    assert.ok(edge?.ops.includes(`eq:follower_id:${VIEWER}`) && edge.ops.includes(`eq:following_id:${PARTNER}`));
    assert.deepEqual(rpcs, ["hidden_author_ids"]);
  });

  it("your own: one read of your profile, no follow edge", async () => {
    const { supabase, calls } = fakeClient({ session: true, rows });
    const loaded = await loadScreenFirst(supabase, { screen: "profile", username: null });
    assert.equal(loaded?.user?.id, VIEWER);
    assert.equal(loaded?.followsFor, null);
    assert.deepEqual([...new Set(calls.map((call) => call.table))], ["profiles"]);
  });

  it("a visitor sees someone's profile with no viewer and no follow read", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: false, rows });
    const loaded = await loadScreenFirst(supabase, { screen: "profile", username: "partner" });
    assert.equal(loaded?.user, null);
    assert.deepEqual(loaded?.profiles.map((person) => person.id), [PARTNER]);
    assert.deepEqual([...new Set(calls.map((call) => call.table))], ["profiles"]);
    assert.deepEqual(rpcs, []);
  });

  it("a visitor has no profile of their own to read", async () => {
    const { supabase, calls } = fakeClient({ session: false, rows });
    assert.equal(await loadScreenFirst(supabase, { screen: "profile", username: null }), null);
    assert.deepEqual(calls, []);
  });

  it("steps aside for someone hidden from the viewer, so a blocked account never draws early", async () => {
    const { supabase, calls } = fakeClient({ session: true, hidden: [PARTNER], rows });
    assert.equal(await loadScreenFirst(supabase, { screen: "profile", username: "partner" }), null);
    assert.ok(!calls.some((call) => call.table === "follows"));
  });

  it("gives up when the viewer's own profile did not come back", async () => {
    const { supabase } = fakeClient({ session: true, rows: (call) => (call.table === "profiles" ? [profileRow(PARTNER, "partner")] : []) });
    assert.equal(await loadScreenFirst(supabase, { screen: "profile", username: "partner" }), null);
  });

  it("hands a cancel signal to every request, so a stuck one can be let go", async () => {
    const stop = new AbortController();
    const { supabase, calls, rpcs, signals } = fakeClient({ session: true, rows });
    await loadScreenFirst(supabase, { screen: "profile", username: "partner" }, stop.signal);
    assert.equal(signals.length, calls.length + rpcs.length);
    assert.ok(signals.every((signal) => signal === stop.signal));
  });
});

describe("showing the first read", () => {
  const loaded: ScreenFirstRead = {
    user: profile(VIEWER, "viewer"),
    profiles: [profile(VIEWER, "viewer"), profile(PARTNER, "partner")],
    follows: [{ followerId: VIEWER, followingId: PARTNER, createdAt: "2026-11-01T00:00:00.000Z" }],
    followsFor: PARTNER,
    thread: { partnerId: PARTNER, page: { rows: [message("m1", 1), message("m2", 2, VIEWER, PARTNER)], next: null } },
  };

  it("sets the viewer, adds the people, the follow edge and the thread, and keeps the rest", () => {
    const before: SocialSnapshot = {
      ...empty,
      profiles: [profile(OTHER, "other")],
      messages: [message("x1", 0, OTHER, VIEWER)],
    };
    const after = applyScreenFirst(before, loaded);
    assert.equal(after.user?.id, VIEWER);
    assert.deepEqual(after.profiles.map((person) => person.id).sort(), [VIEWER, PARTNER, OTHER].sort());
    assert.deepEqual(after.follows, loaded.follows);
    assert.deepEqual(after.messages.map((row) => row.id), ["x1", "m1", "m2"]);
    assert.equal(after.posts, before.posts);
  });

  it("never doubles a follow edge that is already there", () => {
    const after = applyScreenFirst({ ...empty, follows: loaded.follows }, loaded);
    assert.equal(after.follows.length, 1);
  });

  it("a profile read leaves the messages alone", () => {
    const before = { ...empty, messages: [message("x1", 0, OTHER, VIEWER)] };
    assert.equal(applyScreenFirst(before, { ...loaded, thread: null }).messages, before.messages);
  });

  it("leaves a snapshot that already has another viewer alone", () => {
    const before = { ...empty, user: profile(OTHER, "other") };
    assert.equal(applyScreenFirst(before, loaded), before);
    assert.equal(applyScreenFirst(before, { ...loaded, user: null }), before);
  });

  it("remembers where the thread's Load older continues, so the thread is not read twice", () => {
    const next = { createdAt: "2026-12-08T09:01:00.000Z", id: "m1" };
    const cursors = cursorsAfterScreenFirst(emptyInboxCursors(), {
      ...loaded,
      thread: { partnerId: PARTNER, page: { rows: [], next } },
    });
    assert.equal(cursors.viewerId, VIEWER);
    assert.deepEqual(cursors.threads, { [PARTNER]: next });
    const profileOnly = emptyInboxCursors();
    assert.equal(cursorsAfterScreenFirst(profileOnly, { ...loaded, thread: null }), profileOnly);
  });
});

describe("screen first, wired in", () => {
  const provider = read("components/social-provider.tsx");
  const thread = read("components/message-thread.tsx");
  const view = read("components/profile-view.tsx");

  it("stays off the first load: only the path check is imported at the top", () => {
    assert.doesNotMatch(provider, /^import [^;]* from "@\/lib\/social\/screen-first";/m);
    assert.match(provider, /const loadScreenFirstLib = \(\) => import\("@\/lib\/social\/screen-first"\);/);
    assert.match(provider, /import \{ isScreenFirstPath \} from "@\/lib\/social\/screen-first-path";/);
    assert.doesNotMatch(read("lib/social/screen-first-path.ts"), /^import /m);
    assert.doesNotMatch(read("lib/social/screen-first.ts"), /^import [^;]* from "(@\/lib\/social|\.)\/remote";/m);
  });

  it("runs before the site snapshot on those screens only, and only before the first full load", () => {
    assert.match(provider, /const firstRead =\s*isScreenFirstPath\(pathname\) && !fullSnapshotRef\.current\s*\? capped\(/);
    assert.match(provider, /: inboxFirst;\s*void firstRead\s*\.then\(\(\) => \(alive\(\) \? loadOnce\(inflightRef\.current, "snapshot"/);
  });

  it("has the same time cap as the inbox read, and cancels a stuck read at the cap", () => {
    const start = provider.indexOf("const firstRead =");
    const block = provider.slice(start, provider.indexOf("void firstRead", start));
    assert.match(block, /lib\.readScreenFirst\(client, pathname, stopScreenFirst\.signal\)\),\s*INBOX_FIRST_CAP_MS,\s*\)/);
    assert.match(block, /if \(!first\) stopScreenFirst\.abort\(\);/);
  });

  it("never lets a late first read replace the full snapshot, and a failed one is not an error", () => {
    assert.match(provider, /if \(!first\?\.ok \|\| !alive\(\) \|\| fullSnapshotRef\.current\) return settleScreenFirst\(false\);\s*setRemote\(first\.apply\);\s*setInboxCursors\(first\.cursors\);\s*settleScreenFirst\(true\);/);
    assert.match(provider, /if \(alive\(\) && !fullSnapshotRef\.current\) setScreenFirstRead\(\{ path: pathname, ok \}\);/);
    assert.match(provider, /\.catch\(\(\) => settleScreenFirst\(false\)\)/);
  });

  it("hands the provider the read ready to lay over what it holds", async () => {
    const hit = fakeClient({ session: true, rows });
    const first = await readScreenFirst(hit.supabase, "/messages/partner");
    assert.equal(first.ok, true);
    assert.deepEqual(first.apply(empty).messages.map((row) => row.id), ["m1", "m2"]);
    assert.deepEqual(Object.keys(first.cursors(emptyInboxCursors()).threads), [PARTNER]);
    const miss = await readScreenFirst(fakeClient({ session: false, rows }).supabase, "/profile");
    assert.equal(miss.ok, false);
    assert.equal(miss.apply(empty), empty);
    const cursors = emptyInboxCursors();
    assert.equal(miss.cursors(cursors), cursors);
  });

  it("keeps the sold/traded sheet off the thread's first load", () => {
    assert.doesNotMatch(thread, /^import [^;]* from "@\/components\/deal-sheet";/m);
    assert.match(thread, /const DealSheet = lazyPart\(\(\) => import\("@\/components\/deal-sheet"\)/);
  });

  it("keeps the tab's rows off the profile's first load, with the same loading rows until they are in", () => {
    assert.doesNotMatch(view, /^import [^;]* from "@\/components\/(tweet|timeline-ui|profile\/profile-panel)";/m);
    assert.match(view, /const ProfilePanel = lazyPart\(\s*\(\) => import\("@\/components\/profile\/profile-panel"\)\.then\(\(mod\) => mod\.ProfilePanel\),\s*ProfilePanelLoading,\s*\{ name: "profile-panel", failed: PartLoadFailed \},/);
    assert.match(view, /useEffect\(\(\) => ProfilePanel\.warm\(\), \[\]\);/);
    assert.match(view, /\{ready \? \(\s*<ProfilePanel/);
    assert.doesNotMatch(read("components/profile/profile-panel-loading.tsx"), /tweet|timeline-ui/);
  });

  it("offers `screenReady` beside `ready`, for the screen it was read for only", () => {
    assert.match(provider, /const screenReady = screenFirstRead\?\.path === pathname && screenFirstRead\.ok;/);
    assert.match(provider, /^\s+screenReady: boolean;/m);
    assert.match(provider, /^\s+screenPending: boolean;/m);
  });

  it("draws a thread as soon as its own messages are in, unless a card or post is attached", () => {
    assert.match(thread, /const shown = ready \|\| \(screenReady && Boolean\(partner && user\) && !cardParam && !postParam\);/);
    assert.match(thread, /if \(!shown \|\| \(!partner && !partnerRead\.ready\)\) \{/);
  });

  it("still marks a thread read, and sends, only once the whole app is ready", () => {
    assert.match(thread, /if \(!ready \|\| !user \|\| !partner\) return;\s*markThreadRead\(partner\.id\);/);
    assert.match(thread, /if \(pending \|\| !partner \|\| !ready\) return;/);
    assert.match(thread, /const canSend = ready && !pending/);
  });

  it("draws a profile's header and cards on its own read; posts and the buttons wait for the full load", () => {
    assert.match(view, /const shown = ready \|\| \(screenReady && Boolean\(profile\) && \(Boolean\(username\) \|\| Boolean\(user\)\)\);/);
    assert.match(view, /if \(!shown \|\| cardsRedirect\) return <ProfileSkeleton \/>;/);
    assert.match(view, /inert=\{ready \? undefined : true\}/);
    assert.match(view, /disabled=\{editing \|\| !ready\}/);
  });

  it("does not read the person a second time while the first read is on its way", () => {
    assert.match(view, /useProfiles\(username && !profile && !screenPending \? \{ usernames: \[username\] \} : null\)/);
    assert.match(thread, /useProfiles\(partner \|\| screenPending \? null : \{ usernames: \[username\] \}\)/);
  });

  it("holds follow counts until the follow edges are known, so a count never ticks after it shows", () => {
    const counts = read("lib/social/use-follow-counts.ts");
    assert.match(counts, /const known = ready \|\| screenReady;/);
    assert.match(counts, /if \(own \|\| !userId \|\| !known\) return;/);
    assert.match(counts, /if \(own\) \{\s*return userId && ready/);
  });
});
