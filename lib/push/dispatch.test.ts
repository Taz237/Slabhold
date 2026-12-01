import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  flushForActor,
  processRow,
  runTail,
  runTailsWhenDue,
  sweepTails,
  type GroupRow,
  type GroupState,
  type OutboxRow,
  type OutboxStatus,
  type PushStore,
  type SendContext,
} from "./dispatch";
import { pushGroupKey } from "./group";
import { runPushSweep } from "./sweep";
import { DEFAULT_PREFS, type NotificationPrefs, type SourceKind } from "./prefs";
import type { PushActor, PushPayload } from "./payload";
import type { DeliveryResult, PushSubscriptionRow, WebPushSender } from "./send";

const ME = "11111111-1111-4111-8111-111111111111";
const POST = "22222222-2222-4222-8222-222222222222";
const T0 = Date.parse("2026-10-30T18:00:00.000Z");
const config = { publicKey: "pub", privateKey: "priv", subject: "mailto:team@example.com" };

const NAMES = ["Jordan Hale", "Maya Chen", "Sam Ortiz", "Lee Park", "Ava Brooks", "Noah Diaz", "Zoe Kim", "Eli Ross"];

/** An in-memory outbox with the same rules as the SQL functions. */
class FakeStore implements PushStore {
  now = T0;
  rows: OutboxRow[] = [];
  sources = new Set<string>();
  people = new Map<string, PushActor>();
  blocks = new Set<string>();
  mutes = new Set<string>();
  hiddenPosts = new Set<string>();
  deletedPosts = new Set<string>();
  prefs = new Map<string, NotificationPrefs>();
  subs = new Map<string, PushSubscriptionRow[]>();
  unreadDms = 0;
  leases = new Map<string, number>();
  removed: string[] = [];
  prunes = 0;
  private seq = 0;

  constructor() {
    NAMES.forEach((name, index) => {
      const id = `a${index}`;
      this.people.set(id, { id, displayName: name, username: name.toLowerCase().replace(" ", ""), avatarUrl: null });
    });
    this.people.set(ME, { id: ME, displayName: "Me", username: "me", avatarUrl: null });
    this.subs.set(ME, [{ id: "s1", endpoint: "https://fcm.googleapis.com/fcm/send/1", p256dh: "k", auth: "a" }]);
  }

  add(kind: SourceKind, actorId: string, at = this.now, postId: string | null = kind === "follow" || kind === "dm" ? null : POST) {
    const id = `o${++this.seq}`;
    const sourceId = `src${this.seq}`;
    this.sources.add(sourceId);
    const row: OutboxRow = {
      id,
      recipientId: ME,
      actorId,
      kind,
      postId,
      notificationId: kind === "dm" ? null : sourceId,
      messageId: kind === "dm" ? sourceId : null,
      createdAt: new Date(at).toISOString(),
      status: "pending",
      sentAt: null,
      attempts: 0,
      groupKey: pushGroupKey(kind, postId, actorId),
    };
    this.rows.push(row);
    return row;
  }

  sourceOf(row: OutboxRow) {
    return (row.notificationId ?? row.messageId)!;
  }

  private valid(row: OutboxRow) {
    return (
      this.sources.has(this.sourceOf(row)) &&
      Boolean(row.actorId && this.people.has(row.actorId)) &&
      !this.blocks.has(`${row.actorId}|${row.recipientId}`) &&
      !this.blocks.has(`${row.recipientId}|${row.actorId}`) &&
      !this.mutes.has(`${row.recipientId}|${row.actorId}`)
    );
  }

  async claimForActor(actorId: string) {
    const claimed = this.rows.filter(
      (row) => row.status === "pending" && row.actorId === actorId && this.now - Date.parse(row.createdAt) < 10 * 60_000,
    );
    for (const row of claimed) row.attempts += 1;
    return claimed.map((row) => ({ ...row }));
  }
  async claimOverdue() {
    return [];
  }
  async context(row: OutboxRow): Promise<SendContext | null> {
    const post = row.postId && !this.deletedPosts.has(row.postId) ? { hidden: this.hiddenPosts.has(row.postId) } : null;
    return {
      sourceExists: this.sources.has(this.sourceOf(row)),
      recipientExists: true,
      actor: (row.actorId && this.people.get(row.actorId)) || null,
      post,
      text: row.kind === "dm" ? "Still have the Wemby?" : "Pulled a 2018 Prizm Luka silver",
      messageKind: row.kind === "dm" ? "text" : null,
      blocked: this.blocks.has(`${row.actorId}|${row.recipientId}`) || this.blocks.has(`${row.recipientId}|${row.actorId}`),
      muted: this.mutes.has(`${row.recipientId}|${row.actorId}`),
      prefs: this.prefs.get(row.recipientId) ?? DEFAULT_PREFS,
      subscriptionCount: this.subs.get(row.recipientId)?.length ?? 0,
      badge: 7,
    };
  }
  async groupState(recipientId: string, groupKey: string): Promise<GroupState> {
    const sent = this.rows.filter((row) => row.recipientId === recipientId && row.status === "sent" && row.sentAt);
    const inGroup = sent.filter((row) => row.groupKey === groupKey).map((row) => row.sentAt!).sort();
    const age = (row: OutboxRow) => this.now - Date.parse(row.sentAt!);
    return {
      lastPushAt: inGroup.at(-1) ?? null,
      sentLastMinute: sent.filter((row) => age(row) < 60_000).length,
      sentLastHour: sent.filter((row) => age(row) < 3_600_000).length,
      dmUnread: this.unreadDms,
    };
  }
  async groupRows(recipientId: string, groupKey: string): Promise<GroupRow[]> {
    return this.rows
      .filter((row) => row.recipientId === recipientId && row.groupKey === groupKey)
      .filter((row) => row.status === "sent" || row.status === "collapsed")
      .map((row) => ({ ...row, valid: this.valid(row) }));
  }
  async mark(ids: readonly string[], status: OutboxStatus, sentAt: string | null) {
    for (const row of this.rows) {
      if (ids.includes(row.id)) {
        row.status = status;
        row.sentAt = sentAt;
      }
    }
  }
  async subscriptions(recipientId: string) {
    return this.subs.get(recipientId) ?? [];
  }
  async recordDelivery(result: DeliveryResult) {
    this.removed.push(...result.gone);
    for (const [user, list] of this.subs) this.subs.set(user, list.filter((sub) => !result.gone.includes(sub.id)));
  }
  async actors(ids: readonly string[]) {
    return ids.map((id) => this.people.get(id)).filter((actor): actor is PushActor => Boolean(actor));
  }
  async dueTails() {
    const keys = new Map<string, { recipientId: string; groupKey: string }>();
    for (const row of this.rows) {
      if (row.status === "collapsed" && row.sentAt === null) {
        keys.set(`${row.recipientId}|${row.groupKey}`, { recipientId: row.recipientId, groupKey: row.groupKey });
      }
    }
    return [...keys.values()];
  }
  async takeLease(recipientId: string, groupKey: string, seconds: number) {
    const key = `${recipientId}|${groupKey}`;
    if ((this.leases.get(key) ?? 0) > this.now) return false;
    this.leases.set(key, this.now + seconds * 1000);
    return true;
  }
  async releaseLease(recipientId: string, groupKey: string) {
    this.leases.delete(`${recipientId}|${groupKey}`);
  }
  async prune() {
    this.prunes += 1;
  }
}

let store: FakeStore;
let sent: PushPayload[];
let answer: number;

const sender: WebPushSender = {
  async sendNotification(_subscription, body) {
    if (answer >= 400) throw Object.assign(new Error("push service"), { statusCode: answer });
    sent.push(JSON.parse(body) as PushPayload);
    return { statusCode: answer };
  },
};

function dispatcher() {
  return { store, sender, config, now: () => store.now, sleep: async () => {} };
}

async function flushAll() {
  for (const actor of new Set(store.rows.filter((row) => row.status === "pending").map((row) => row.actorId!))) {
    await flushForActor(dispatcher(), actor);
  }
}

beforeEach(() => {
  store = new FakeStore();
  sent = [];
  answer = 201;
});

describe("push dispatch", () => {
  it("sends a single like at once", async () => {
    store.add("like", "a0");
    const { counts } = await flushForActor(dispatcher(), "a0");
    assert.equal(counts.sent, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.title, "Jordan Hale");
    assert.equal(sent[0]!.body, "liked your post\nPulled a 2018 Prizm Luka silver");
    assert.equal(sent[0]!.badge, 7);
    assert.equal(sent[0]!.renotify, true);
    assert.equal(store.rows[0]!.status, "sent");
  });

  it("sends the first of five likes, collapses the rest, then one quiet summary", async () => {
    for (let i = 0; i < 5; i++) {
      store.now = T0 + i * 10_000;
      store.add("like", `a${i}`);
      await flushAll();
    }
    assert.equal(sent.length, 1);
    assert.deepEqual(store.rows.map((row) => row.status), ["sent", "collapsed", "collapsed", "collapsed", "collapsed"]);

    store.now = T0 + 40_000;
    assert.equal(await runTail(dispatcher(), ME, `like:${POST}`), "not_due");
    store.now = T0 + 60_000;
    assert.equal(await runTail(dispatcher(), ME, `like:${POST}`), "sent");
    assert.equal(sent.length, 2);
    const summary = sent[1]!;
    assert.equal(summary.title, "Slabhold");
    assert.equal(summary.body, "Ava Brooks and 4 others liked your post");
    assert.equal(summary.renotify, false);
    assert.equal(summary.tag, `like:${POST}`);
    assert.equal(summary.url, `/posts/${POST}`);
    // The summary ran once: a second tail has nothing left.
    assert.equal(await runTail(dispatcher(), ME, `like:${POST}`), "empty");
  });

  it("leaves unliked actors out of the summary count", async () => {
    const rows = [];
    for (let i = 0; i < 5; i++) {
      store.now = T0 + i * 5_000;
      rows.push(store.add("like", `a${i}`));
      await flushAll();
    }
    store.sources.delete(store.sourceOf(rows[2]!));
    store.sources.delete(store.sourceOf(rows[4]!));
    store.now = T0 + 61_000;
    await sweepTails(dispatcher());
    assert.equal(sent.at(-1)!.body, "Lee Park and 2 others liked your post");
  });

  it("sends nothing when every collapsed actor is gone", async () => {
    store.add("like", "a0");
    await flushAll();
    store.now += 5_000;
    const second = store.add("like", "a1");
    await flushAll();
    store.sources.delete(store.sourceOf(second));
    store.now = T0 + 65_000;
    assert.equal(await runTail(dispatcher(), ME, `like:${POST}`), "skipped");
    assert.equal(sent.length, 1);
  });

  it("collapses three DMs into '3 new messages from' the sender", async () => {
    for (let i = 0; i < 3; i++) {
      store.now = T0 + i * 3_000;
      store.add("dm", "a0");
      await flushAll();
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.body, "Still have the Wemby?");
    assert.equal(sent[0]!.url, "/messages/jordanhale");
    store.unreadDms = 3;
    store.now = T0 + 60_000;
    await runTail(dispatcher(), ME, "dm:a0");
    assert.equal(sent[1]!.title, "Jordan Hale");
    assert.equal(sent[1]!.body, "3 new messages from Jordan Hale");
    assert.equal(sent[1]!.renotify, false);
  });

  it("skips a DM summary once the chat was read", async () => {
    store.add("dm", "a0");
    await flushAll();
    store.now += 2_000;
    store.add("dm", "a0");
    await flushAll();
    store.unreadDms = 0;
    store.now = T0 + 62_000;
    assert.equal(await runTail(dispatcher(), ME, "dm:a0"), "skipped");
    assert.equal(sent.length, 1);
  });

  it("runs the trailing summary from the flush's after() once the window closes", async () => {
    store.add("like", "a0");
    await flushAll();
    store.now += 20_000;
    store.add("like", "a1");
    const { tails } = await flushForActor(dispatcher(), "a1");
    assert.equal(tails.length, 1);
    assert.equal(tails[0]!.dueAt, T0 + 60_000);
    const waits: number[] = [];
    await runTailsWhenDue(
      {
        ...dispatcher(),
        sleep: async (ms) => {
          waits.push(ms);
          store.now += ms;
        },
      },
      tails,
      50_000,
    );
    assert.deepEqual(waits, [40_000]);
    assert.equal(sent.at(-1)!.body, "Maya Chen and Jordan Hale liked your post");
  });
});

describe("push safety at send time", () => {
  const cases: [string, () => void][] = [
    ["self", () => store.add("like", ME)],
    ["blocked by the recipient", () => (store.blocks.add(`${ME}|a0`), store.add("like", "a0"))],
    ["blocked by the actor", () => (store.blocks.add(`a0|${ME}`), store.add("like", "a0"))],
    ["muted", () => (store.mutes.add(`${ME}|a0`), store.add("like", "a0"))],
    ["hidden post", () => (store.hiddenPosts.add(POST), store.add("like", "a0"))],
    ["deleted post", () => (store.deletedPosts.add(POST), store.add("like", "a0"))],
    ["deleted source row (unlike)", () => store.sources.delete(store.sourceOf(store.add("like", "a0")))],
    ["deleted source row (unfollow)", () => store.sources.delete(store.sourceOf(store.add("follow", "a0")))],
    ["deleted message", () => store.sources.delete(store.sourceOf(store.add("dm", "a0")))],
    ["deleted actor", () => (store.people.delete("a0"), store.add("like", "a0"))],
    ["type turned off", () => (store.prefs.set(ME, { ...DEFAULT_PREFS, like: false }), store.add("like", "a0"))],
    [
      "quiet hours",
      () => (
        store.prefs.set(ME, { ...DEFAULT_PREFS, quietEnabled: true, quietStart: "13:00", quietEnd: "15:00" }),
        store.add("like", "a0")
      ),
    ],
    ["no subscriptions", () => (store.subs.set(ME, []), store.add("like", "a0"))],
    ["stale row", () => store.add("like", "a0", T0 - 11 * 60_000)],
  ];

  for (const [label, setup] of cases) {
    it(`skips: ${label}`, async () => {
      setup();
      const row = store.rows[0]!;
      await processRow(dispatcher(), row);
      assert.equal(sent.length, 0);
      assert.equal(store.rows[0]!.status, "skipped");
    });
  }

  it("still pushes a different type when one is off", async () => {
    store.prefs.set(ME, { ...DEFAULT_PREFS, like: false });
    store.add("follow", "a0");
    await flushAll();
    assert.equal(sent[0]!.body, "followed you");
    assert.equal(sent[0]!.url, "/u/jordanhale");
  });
});

describe("push rate limits per recipient", () => {
  it("sends six in a minute and collapses the seventh into a later summary", async () => {
    for (let i = 0; i < 7; i++) {
      store.now = T0 + i * 1_000;
      store.add("like", `a${i}`, store.now, `post-${i}`);
      await flushAll();
    }
    assert.equal(sent.length, 6);
    assert.equal(store.rows[6]!.status, "collapsed");
    // Never dropped: it goes out once the minute has passed.
    store.now = T0 + 61_000;
    await sweepTails(dispatcher());
    assert.equal(sent.length, 7);
    assert.equal(sent[6]!.title, "Zoe Kim");
    assert.equal(sent[6]!.renotify, false);
  });
});

describe("push delivery bookkeeping", () => {
  it("deletes a subscription on 410 and marks the row skipped", async () => {
    answer = 410;
    store.add("like", "a0");
    await flushAll();
    assert.deepEqual(store.removed, ["s1"]);
    assert.equal(store.rows[0]!.status, "skipped");
  });

  it("marks the row failed after a 5xx and its retry", async () => {
    answer = 502;
    store.add("like", "a0");
    await flushAll();
    assert.equal(store.rows[0]!.status, "failed");
    assert.deepEqual(store.removed, []);
  });

  it("does not send a lead while another sender holds the group", async () => {
    await store.takeLease(ME, `like:${POST}`, 30);
    store.add("like", "a0");
    await flushAll();
    assert.equal(sent.length, 0);
    assert.equal(store.rows[0]!.status, "collapsed");
  });
});

/** A burst in one group: the first actor pushes at once, the rest collapse. Returns the rows. */
async function burst(kind: SourceKind, actors: string[]) {
  const rows: OutboxRow[] = [];
  for (const [index, actor] of actors.entries()) {
    store.now = T0 + index * 5_000;
    rows.push(store.add(kind, actor));
    await flushAll();
  }
  store.now = T0 + 61_000;
  return rows;
}

function groupOf(kind: SourceKind, actor = "a0") {
  return pushGroupKey(kind, kind === "follow" || kind === "dm" ? null : POST, actor);
}

const PREVIEW_TEXT = /Pulled a 2018 Prizm Luka silver|Still have the Wemby\?/;

describe("push safety in trailing summaries", () => {
  for (const kind of ["like", "comment", "repost", "quote", "mention"] as const) {
    for (const [label, change] of [
      ["hidden", () => store.hiddenPosts.add(POST)],
      ["deleted", () => store.deletedPosts.add(POST)],
    ] as const) {
      it(`skips a ${kind} summary when the post was ${label} after the first push`, async () => {
        await burst(kind, ["a0", "a1", "a2"]);
        assert.equal(sent.length, 1);
        change();
        assert.equal(await runTail(dispatcher(), ME, groupOf(kind)), "skipped");
        assert.equal(sent.length, 1);
        assert.deepEqual(store.rows.map((row) => row.status), ["sent", "skipped", "skipped"]);
      });
    }

    it(`skips a single ${kind} on a hidden post`, async () => {
      store.hiddenPosts.add(POST);
      store.add(kind, "a0");
      await flushAll();
      assert.equal(sent.length, 0);
      assert.equal(store.rows[0]!.status, "skipped");
    });
  }

  for (const [label, hide] of [
    ["muted", (actor: string) => store.mutes.add(`${ME}|${actor}`)],
    ["blocked by the recipient", (actor: string) => store.blocks.add(`${ME}|${actor}`)],
    ["blocking the recipient", (actor: string) => store.blocks.add(`${actor}|${ME}`)],
  ] as const) {
    it(`leaves a ${label} actor who isn't the newest out of names and count`, async () => {
      await burst("like", ["a0", "a1", "a2", "a3"]);
      hide("a2");
      assert.equal(await runTail(dispatcher(), ME, groupOf("like")), "sent");
      const summary = sent.at(-1)!;
      assert.equal(summary.body, "Lee Park and 2 others liked your post");
      assert.doesNotMatch(summary.body, /Sam Ortiz/);
    });

    it(`leaves a ${label} first actor out of a two-person summary`, async () => {
      await burst("like", ["a0", "a1", "a2"]);
      hide("a0");
      await runTail(dispatcher(), ME, groupOf("like"));
      assert.equal(sent.at(-1)!.body, "Sam Ortiz and Maya Chen liked your post");
    });

    it(`skips the summary when the newest actor is ${label} after the first push`, async () => {
      await burst("like", ["a0", "a1"]);
      hide("a1");
      assert.equal(await runTail(dispatcher(), ME, groupOf("like")), "skipped");
      assert.equal(sent.length, 1);
    });

    it(`skips a DM summary once the sender is ${label}`, async () => {
      await burst("dm", ["a0", "a0", "a0"]);
      store.unreadDms = 3;
      hide("a0");
      assert.equal(await runTail(dispatcher(), ME, groupOf("dm")), "skipped");
      assert.equal(sent.length, 1);
    });
  }

  it("with the newest actor muted, sums up only the others still valid", async () => {
    await burst("like", ["a0", "a1", "a2", "a3"]);
    store.mutes.add(`${ME}|a3`);
    assert.equal(await runTail(dispatcher(), ME, groupOf("like")), "sent");
    assert.equal(sent.at(-1)!.body, "Sam Ortiz and 2 others liked your post");
    assert.doesNotMatch(JSON.stringify(sent.at(-1)), /Eli Ross|Lee Park/);
  });

  it("skips the summary when the newest actor's context turns muted after the group read", async () => {
    await burst("like", ["a0", "a1", "a2"]);
    const context = store.context.bind(store);
    store.context = async (row) => ({ ...(await context(row))!, muted: true });
    assert.equal(await runTail(dispatcher(), ME, groupOf("like")), "skipped");
    assert.equal(sent.length, 1);
  });
});

describe("Show previews off in trailing summaries", () => {
  beforeEach(() => {
    store.prefs.set(ME, { ...DEFAULT_PREFS, showPreviews: false });
  });

  it("sends no message text in a DM summary", async () => {
    await burst("dm", ["a0", "a0", "a0"]);
    assert.equal(sent[0]!.body, "New message");
    store.unreadDms = 3;
    await runTail(dispatcher(), ME, groupOf("dm"));
    assert.equal(sent[1]!.title, "Jordan Hale");
    assert.equal(sent[1]!.body, "3 new messages from Jordan Hale");
    for (const payload of sent) assert.doesNotMatch(JSON.stringify(payload), PREVIEW_TEXT);
  });

  it("says New message when one DM is left unread", async () => {
    await burst("dm", ["a0", "a0"]);
    store.unreadDms = 1;
    await runTail(dispatcher(), ME, groupOf("dm"));
    assert.equal(sent[1]!.body, "New message");
    assert.equal(sent[1]!.title, "Jordan Hale");
  });

  for (const kind of ["like", "comment", "repost", "quote", "mention"] as const) {
    it(`keeps names but no post text in a ${kind} summary`, async () => {
      await burst(kind, ["a0", "a1", "a2"]);
      await runTail(dispatcher(), ME, groupOf(kind));
      assert.equal(sent.length, 2);
      assert.match(sent[1]!.body, /^Sam Ortiz and 2 others /);
      for (const payload of sent) assert.doesNotMatch(JSON.stringify(payload), PREVIEW_TEXT);
    });

    it(`falls back to the private single when one ${kind} actor is left`, async () => {
      await burst(kind, ["a0", "a1"]);
      store.sources.delete(store.sourceOf(store.rows[0]!));
      await runTail(dispatcher(), ME, groupOf(kind));
      assert.equal(sent[1]!.title, "Maya Chen");
      assert.doesNotMatch(JSON.stringify(sent[1]), PREVIEW_TEXT);
    });
  }
});

describe("push sweep cron", () => {
  it("does nothing without the service role", async () => {
    assert.deepEqual(await runPushSweep({ dispatcher: null, prune: null }), { ok: true, available: false });
  });

  it("prunes and sends nothing without VAPID keys", async () => {
    store.add("like", "a0", T0 - 20 * 60_000);
    const result = await runPushSweep({ dispatcher: null, prune: () => store.prune() });
    assert.deepEqual(result, { ok: true, available: false, pruned: true });
    assert.equal(store.prunes, 1);
    assert.equal(sent.length, 0);
    assert.equal(store.rows[0]!.status, "pending");
  });

  it("sweeps overdue rows and tails, then prunes, with push on", async () => {
    await burst("like", ["a0", "a1", "a2"]);
    const result = await runPushSweep({ dispatcher: dispatcher(), prune: null });
    assert.equal(result.summaries, 1);
    assert.equal(result.pruned, true);
    assert.equal(store.prunes, 1);
    assert.equal(sent.length, 2);
  });

  it("is scheduled at 11:00, 15:00 and 18:00 UTC after the other crons, twice more on Sundays, and keeps its 401", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    const vercel = JSON.parse(read("vercel.json")) as { regions: string[]; crons: { path: string; schedule: string }[] };
    assert.deepEqual(vercel.regions, ["pdx1"]);
    assert.deepEqual(vercel.crons, [
      { path: "/api/cron/refresh-card-values", schedule: "0 9 * * *" },
      { path: "/api/cron/collection-snapshots", schedule: "30 3 * * *" },
      { path: "/api/cron/push-sweep", schedule: "0 11 * * *" },
      // 10 AM in New York: the first-scan reminder only sends 10 AM to 8 PM local.
      { path: "/api/cron/push-sweep", schedule: "0 15 * * *" },
      // 10 AM Pacific in winter: with 15:00, every mainland US zone gets a sweep in hours.
      { path: "/api/cron/push-sweep", schedule: "0 18 * * *" },
      // Sundays only, for the weekly recap: 10 AM in New York in daylight time (15:00 is 11 AM then).
      { path: "/api/cron/push-sweep", schedule: "0 14 * * 0" },
      // Sundays only: late morning in Hawaii and midday in Alaska, which no daily sweep reaches in hours.
      { path: "/api/cron/push-sweep", schedule: "0 21 * * 0" },
    ]);
    const route = read("app/api/cron/push-sweep/route.ts");
    assert.match(route, /if \(!cronAuthorized\(request\)\) return Response\.json\(\{ error: "Unauthorized" \}, \{ status: 401 \}\);/);
    assert.doesNotMatch(route, /Not on a\s+(\*\s+)?schedule/);
  });
});
