import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyInboxFirst, isInboxFirstPath, loadInboxFirst } from "./inbox-first";
import { INBOX_FIRST_CAP_MS, capped } from "./inbox-first-path";
import type { Post, Profile, SocialSnapshot } from "./types";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const ACTOR = "22222222-2222-4222-8222-222222222222";
const PARTNER = "33333333-3333-4333-8333-333333333333";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

type Call = { table: string; ops: string[] };

/** Records every table and rpc read, and answers each from `rows`. */
function fakeClient(options: { session: boolean; rows?: (call: Call) => unknown[] }) {
  const calls: Call[] = [];
  const rpcs: string[] = [];
  /** How many rpc reads were handed a cancel signal. */
  const rpcSignals: AbortSignal[] = [];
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
          rpcSignals.push(signal);
          return answer;
        },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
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
              call.ops.push(`${String(key)}:${args.map((arg) => (typeof arg === "object" ? JSON.stringify(arg) : String(arg))).join(":")}`);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  } as unknown as SupabaseClient;
  return { supabase, calls, rpcs, rpcSignals };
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

const noteRow = {
  id: "note-1",
  recipient_id: VIEWER,
  actor_id: ACTOR,
  kind: "like",
  post_id: "post-1",
  preview: null,
  href: null,
  metadata: null,
  read: false,
  created_at: "2026-12-08T10:00:00.000Z",
};

const messageRow = {
  id: "message-1",
  sender_id: PARTNER,
  receiver_id: VIEWER,
  content: "Is the Wemby still for trade?",
  created_at: "2026-12-08T09:00:00.000Z",
  read: false,
};

function signedInRows(call: Call): unknown[] {
  if (call.table === "notifications") return [noteRow];
  if (call.table === "messages") return [messageRow];
  if (call.table === "profiles") {
    return [profileRow(VIEWER, "viewer"), profileRow(ACTOR, "actor"), profileRow(PARTNER, "partner")];
  }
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

const emptySnapshot: SocialSnapshot = {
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

describe("which screens read their own lists first", () => {
  it("is the Notifications list and the Messages inbox", () => {
    assert.equal(isInboxFirstPath("/notifications"), true);
    assert.equal(isInboxFirstPath("/messages"), true);
    assert.equal(isInboxFirstPath("/messages/"), true);
  });

  it("is no other screen", () => {
    for (const path of ["/", "/home", "/messages/flipcity", "/settings/notifications", "/notifications/x", "/p/abc"]) {
      assert.equal(isInboxFirstPath(path), false, path);
    }
  });
});

describe("the inbox-first read", () => {
  it("reads the viewer's notifications, messages and the people in them, and nothing from the feed", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: true, rows: signedInRows });
    const loaded = await loadInboxFirst(supabase);
    assert.ok(loaded);
    const tables = new Set(calls.map((call) => call.table));
    assert.deepEqual([...tables].sort(), ["messages", "notifications", "profiles"]);
    assert.deepEqual([...new Set(rpcs)], ["hidden_author_ids"]);
    assert.equal(loaded.user.id, VIEWER);
    assert.equal(loaded.user.email, "viewer@example.com");
    assert.deepEqual(loaded.notifications.map((note) => note.id), ["note-1"]);
    assert.deepEqual(loaded.messages.map((message) => message.id), ["message-1"]);
    assert.deepEqual(loaded.profiles.map((item) => item.id).sort(), [VIEWER, ACTOR, PARTNER].sort());
  });

  it("asks for profiles by the ids its rows name, never the whole table", async () => {
    const { supabase, calls } = fakeClient({ session: true, rows: signedInRows });
    await loadInboxFirst(supabase);
    const profileReads = calls.filter((call) => call.table === "profiles");
    assert.ok(profileReads.length > 0);
    for (const call of profileReads) {
      const byId = call.ops.find((op) => op.startsWith("in:id:"));
      assert.ok(byId, call.ops.join(" | "));
      for (const id of [VIEWER, ACTOR, PARTNER]) assert.ok(byId.includes(id), id);
    }
  });

  it("returns the raw pages, so Load more continues from the same place the snapshot would", async () => {
    const { supabase } = fakeClient({ session: true, rows: signedInRows });
    const loaded = await loadInboxFirst(supabase);
    assert.ok(loaded);
    assert.deepEqual(loaded.inbox.notifications.rows.map((note) => note.id), ["note-1"]);
    assert.equal(loaded.inbox.notifications.next, null);
    assert.deepEqual(loaded.inbox.messages.rows.map((message) => message.id), ["message-1"]);
    assert.equal(loaded.inbox.messages.next, null);
  });

  it("reads nothing for a visitor with no session", async () => {
    const { supabase, calls, rpcs } = fakeClient({ session: false });
    assert.equal(await loadInboxFirst(supabase), null);
    assert.deepEqual(calls, []);
    assert.deepEqual(rpcs, []);
  });

  it("gives up when the viewer's own profile did not come back", async () => {
    const { supabase } = fakeClient({
      session: true,
      rows: (call) => (call.table === "profiles" ? [profileRow(ACTOR, "actor")] : signedInRows(call)),
    });
    assert.equal(await loadInboxFirst(supabase), null);
  });
});

describe("showing the inbox-first read", () => {
  const loaded = {
    user: profile(VIEWER, "viewer"),
    profiles: [profile(VIEWER, "viewer"), profile(ACTOR, "actor")],
    notifications: [
      {
        id: "note-1",
        recipientId: VIEWER,
        actorId: ACTOR,
        kind: "like" as const,
        postId: "post-1",
        preview: null,
        href: null,
        metadata: null,
        createdAt: "2026-12-08T10:00:00.000Z",
        read: false,
      },
    ],
    messages: [],
    inbox: {
      notifications: { rows: [], next: null },
      unreadNotifications: [],
      messages: { rows: [], next: null },
      unreadMessages: [],
    },
  };

  it("sets the viewer and their lists, and keeps everything else as it was", () => {
    const post = { id: "post-9" } as Post;
    const existing: SocialSnapshot = { ...emptySnapshot, posts: [post], profiles: [profile(PARTNER, "partner")] };
    const next = applyInboxFirst(existing, loaded);
    assert.equal(next.user?.id, VIEWER);
    assert.deepEqual(next.notifications.map((note) => note.id), ["note-1"]);
    assert.deepEqual(next.posts, [post]);
    assert.deepEqual(next.profiles.map((item) => item.id).sort(), [VIEWER, ACTOR, PARTNER].sort());
  });

  it("leaves a snapshot that already has another viewer alone", () => {
    const existing: SocialSnapshot = { ...emptySnapshot, user: profile(PARTNER, "partner") };
    assert.equal(applyInboxFirst(existing, loaded), existing);
  });
});

describe("a time cap on the inbox-first read", () => {
  /** A clock the test runs by hand. */
  function fakeTimers() {
    const timers = new Map<number, () => void>();
    let next = 0;
    return {
      schedule: (fn: () => void) => {
        timers.set(++next, fn);
        return next;
      },
      cancel: (id: number) => void timers.delete(id),
      fire: () => {
        for (const fn of [...timers.values()]) fn();
        timers.clear();
      },
      pending: () => timers.size,
    };
  }

  it("is short", () => {
    assert.ok(INBOX_FIRST_CAP_MS >= 1000 && INBOX_FIRST_CAP_MS <= 4000, String(INBOX_FIRST_CAP_MS));
  });

  it("hands back the read when it lands in time, and stops the clock", async () => {
    const clock = fakeTimers();
    const result = await capped(Promise.resolve("rows"), 3000, clock.schedule, clock.cancel);
    assert.equal(result, "rows");
    assert.equal(clock.pending(), 0);
  });

  it("gives up on a read that hangs, so the full load can start", async () => {
    const clock = fakeTimers();
    let asked = 0;
    const waiting = capped(
      new Promise<string>(() => {}),
      3000,
      (fn, ms) => {
        asked = ms;
        return clock.schedule(fn);
      },
      clock.cancel,
    );
    let settled: string | null | undefined;
    void waiting.then((value) => {
      settled = value;
    });
    await Promise.resolve();
    assert.equal(settled, undefined, "still waiting before the cap");
    assert.equal(asked, 3000);
    clock.fire();
    assert.equal(await waiting, null);
  });

  it("drops a read that lands after the cap, so the screen behaves as it does without this read", async () => {
    const clock = fakeTimers();
    let land: (value: string) => void = () => {};
    const waiting = capped(
      new Promise<string>((resolve) => {
        land = resolve;
      }),
      3000,
      clock.schedule,
      clock.cancel,
    );
    clock.fire();
    land("late rows");
    assert.equal(await waiting, null);
  });

  it("passes a failed read on, for the caller to ignore", async () => {
    const clock = fakeTimers();
    await assert.rejects(capped(Promise.reject(new Error("offline")), 3000, clock.schedule, clock.cancel), /offline/);
    assert.equal(clock.pending(), 0);
  });

  it("hands a cancel signal to every request it makes, so a stuck one can be let go", async () => {
    const { supabase, calls, rpcs, rpcSignals } = fakeClient({ session: true, rows: signedInRows });
    const stop = new AbortController();
    assert.ok(await loadInboxFirst(supabase, stop.signal));
    assert.ok(calls.length >= 5, String(calls.length));
    for (const call of calls) {
      assert.ok(call.ops.some((op) => op.startsWith("abortSignal:")), `${call.table} was not cancellable: ${call.ops.join(" ")}`);
    }
    assert.equal(rpcSignals.length, rpcs.length);
    assert.ok(rpcSignals.every((signal) => signal === stop.signal));
  });

  it("makes the same requests with no signal as with one", async () => {
    const plain = fakeClient({ session: true, rows: signedInRows });
    await loadInboxFirst(plain.supabase);
    const stoppable = fakeClient({ session: true, rows: signedInRows });
    await loadInboxFirst(stoppable.supabase, new AbortController().signal);
    const shape = (calls: Call[]) => calls.map((call) => `${call.table} ${call.ops.filter((op) => !op.startsWith("abortSignal:")).join(" ")}`);
    assert.deepEqual(shape(stoppable.calls), shape(plain.calls));
    assert.ok(plain.calls.every((call) => !call.ops.some((op) => op.startsWith("abortSignal:"))));
    assert.equal(plain.rpcSignals.length, 0);
  });

  it("cancels the stuck requests at the cap: left open, the browser holds the full load's same request behind them", () => {
    const provider = read("components/social-provider.tsx");
    assert.match(provider, /const stopInboxFirst = new AbortController\(\);/);
    assert.match(provider, /lib\.loadInboxFirst\(client, stopInboxFirst\.signal\)/);
    assert.match(provider, /if \(!first\) stopInboxFirst\.abort\(\);/);
  });

  it("covers fetching the read's own code too, not only its requests", () => {
    const provider = read("components/social-provider.tsx");
    assert.match(provider, /capped\(\s*loadInboxFirstLib\(\)\.then\(/);
    // No shared in-flight entry: a read dropped at the cap must not be picked up again later.
    assert.doesNotMatch(provider, /"inbox-first"/);
  });
});

describe("inbox first, wired in", () => {
  const provider = read("components/social-provider.tsx");

  it("reads the inbox before the site snapshot on those two screens, and the snapshot straight away everywhere else", () => {
    assert.match(provider, /isInboxFirstPath\(pathname\) && !fullSnapshotRef\.current/);
    assert.match(provider, /loadInboxFirstLib\(\)\.then\(async \(lib\) => \(\{ lib, loaded: await lib\.loadInboxFirst\(client, stopInboxFirst\.signal\) \}\)\),\s*INBOX_FIRST_CAP_MS,/);
    // The snapshot starts only once the inbox read has settled, pass or fail.
    // (A thread or a profile has its own first read instead: lib/social/screen-first.ts.)
    assert.match(provider, /: inboxFirst;\s*void firstRead\s*\.then\(\(\) => \(alive\(\) \? loadOnce\(inflightRef\.current, "snapshot", \(\) => refreshRemote\(client\)\) : undefined\)\)/);
  });

  it("stays off the first load: the hosted reads are asked for, never imported at the top", () => {
    assert.doesNotMatch(read("lib/social/inbox-first.ts"), /^import [^;]* from "(@\/lib\/social|\.)\/remote";/m);
    assert.match(read("lib/social/inbox-first.ts"), /const remote = import\("\.\/remote"\);/);
    // The read itself is fetched only on these two screens. Every other first load gets the path test alone.
    assert.match(provider, /const loadInboxFirstLib = \(\) => import\("@\/lib\/social\/inbox-first"\);/);
    assert.doesNotMatch(provider, /^import [^;]* from "@\/lib\/social\/inbox-first";/m);
    assert.match(provider, /^import \{ INBOX_FIRST_CAP_MS, capped, isInboxFirstPath \} from "@\/lib\/social\/inbox-first-path";/m);
    assert.doesNotMatch(read("lib/social/inbox-first-path.ts"), /^import /m);
  });

  it("never lets a late inbox read replace the full snapshot", () => {
    assert.match(provider, /if \(!first\?\.loaded \|\| !alive\(\) \|\| fullSnapshotRef\.current\) return;/);
  });

  it("keeps `ready` for the rest of the app, and offers `inboxReady` beside it", () => {
    assert.match(provider, /const \[inboxReady, setInboxReady\] = useState\(false\);/);
    assert.match(provider, /^\s+inboxReady,$/m);
  });

  it("draws Notifications as soon as its own rows are in", () => {
    const list = read("components/notifications-view.tsx");
    assert.match(list, /const shown = ready \|\| inboxReady;/);
    assert.match(list, /if \(!shown\) \{/);
    assert.doesNotMatch(list, /if \(!ready\) \{/);
  });

  it("still marks notifications read only once the whole app is ready", () => {
    // The snapshot that follows the inbox read was asked for before any mark.
    // Marking earlier would let it bring the bell badge back.
    const list = read("components/notifications-view.tsx");
    assert.match(list, /if \(!ready \|\| !userId\) return;/);
    assert.match(list, /\}, \[inboxAttempt, markNotificationsRead, ready, refreshInbox, userId\]\);/);
    assert.match(read("components/messages-view.tsx"), /if \(ready && user\) void refreshInbox\(\)\.catch\(\(\) => \{\}\);/);
  });

  it("draws Messages early only when there are conversations to draw", () => {
    const inbox = read("components/messages-view.tsx");
    // An empty inbox suggests people to message, and those come with the snapshot.
    assert.match(inbox, /const shown = ready \|\| \(inboxReady && conversations\.length > 0\);/);
    assert.match(inbox, /if \(!shown\) \{/);
    assert.doesNotMatch(inbox, /if \(!ready\) \{/);
  });
});
