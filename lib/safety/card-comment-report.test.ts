import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteReportedTarget, loadOpenReports, SUSPEND_COMMENT_GONE, suspendReportedUser } from "./moderation";
import {
  REPORT_COMMENT_GONE,
  REPORT_COMMENTS_NOT_READY,
  reportedAccount,
  reportInsert,
  saveReport,
  validateReport,
  type AuthorLookup,
  type ReportInsert,
} from "./report";
import { REPORT_TARGET_TYPES, reportedAccountFor, reportTitle } from "./vouch-report";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Made-up collectors, cards and comments. Nobody here is a real account.
const MOD = uuid(900);
const REPORTER = uuid(1);
const WRITER = uuid(2);
const OWNER = uuid(3);
const CARD = uuid(40);
const COMMENT = uuid(60);
const GONE_COMMENT = uuid(61);

const input = { reporterId: REPORTER, targetType: "card_comment", targetId: COMMENT, reportedUserId: WRITER, reason: "spam" };

describe("reporting a comment on a card", () => {
  it("is a report target, saved under its own type", () => {
    assert.ok(REPORT_TARGET_TYPES.includes("card_comment"));
    assert.equal(validateReport({ reason: "spam", targetType: "card_comment" }), null);
    assert.deepEqual(reportInsert({ ...input, targetId: ` ${COMMENT} `, details: " Selling fakes in the comments " }), {
      reporter_id: REPORTER,
      target_type: "card_comment",
      target_id: COMMENT,
      reported_user_id: WRITER,
      reason: "spam",
      details: "Selling fakes in the comments",
    });
    assert.equal(reportTitle("card_comment"), "Report comment");
  });

  it("is about the comment's real writer, read from card_comments, never the id the client sent", async () => {
    const calls: string[] = [];
    const lookup: AuthorLookup = async (table, id) => {
      calls.push(`${table}:${id}`);
      return { userId: id === COMMENT ? WRITER : null };
    };
    assert.deepEqual(await reportedAccount("card_comment", COMMENT, lookup), { userId: WRITER });
    assert.deepEqual(await reportedAccountFor("card_comment", COMMENT, lookup, { claimed: OWNER }), { userId: WRITER });
    assert.deepEqual(calls, [`card_comments:${COMMENT}`, `card_comments:${COMMENT}`]);
    // Deleted, or hidden from the reporter by a block: nothing to report.
    assert.deepEqual(await reportedAccount("card_comment", GONE_COMMENT, lookup), { error: REPORT_COMMENT_GONE });
  });

  it("is sent with the same server action as every other report", () => {
    const actions = read("lib/safety/actions.ts");
    assert.match(actions, /supabase\.from\(table\)\.select\("user_id"\)\.eq\("id", id\)\.maybeSingle\(\)/);
    assert.match(actions, /reportCapReached\(/);
  });

  it("saves the report", async () => {
    const saved: ReportInsert[] = [];
    const result = await saveReport(
      {
        async insert(row) {
          saved.push(row);
          return {};
        },
      },
      input,
    );
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(saved.map((row) => [row.target_type, row.target_id, row.reported_user_id]), [["card_comment", COMMENT, WRITER]]);
  });

  it("treats a second report of the same comment by the same person as sent, like every other report", async () => {
    const rows: ReportInsert[] = [];
    const db = {
      // The table's unique (reporter_id, target_type, target_id).
      async insert(row: ReportInsert) {
        if (rows.some((kept) => kept.reporter_id === row.reporter_id && kept.target_type === row.target_type && kept.target_id === row.target_id)) {
          return { error: "duplicate key value violates unique constraint", code: "23505" };
        }
        rows.push(row);
        return {};
      },
    };
    assert.deepEqual(await saveReport(db, input), { ok: true });
    assert.deepEqual(await saveReport(db, { ...input, reason: "harassment" }), { ok: true });
    assert.equal(rows.length, 1, "no second row");
    // Someone else reporting the same comment is their own report.
    assert.deepEqual(await saveReport(db, { ...input, reporterId: OWNER }), { ok: true });
    assert.equal(rows.length, 2);
  });

  it("says so plainly when the comment is gone or the database change hasn't been run", async () => {
    const failing = (code: string) => ({ insert: async () => ({ error: "raw database words", code }) });
    assert.deepEqual(await saveReport(failing("P0002"), input), { ok: false, error: REPORT_COMMENT_GONE });
    for (const code of ["22023", "23514"]) {
      assert.deepEqual(await saveReport(failing(code), input), { ok: false, error: REPORT_COMMENTS_NOT_READY }, code);
    }
    assert.doesNotMatch(REPORT_COMMENTS_NOT_READY + REPORT_COMMENT_GONE, /\b(free|best|number one)\b|\bAI\b/i);
    // Other reports keep their own words.
    assert.deepEqual(await saveReport(failing("23514"), { ...input, targetType: "post" }), { ok: false, error: "raw database words" });
  });
});

type Row = Record<string, unknown>;
type Tables = { reports?: Row[]; card_comments?: Row[]; cards?: Row[]; profiles?: Row[]; posts?: Row[] };

function fakeAdmin(tables: Tables, options: { noCardComments?: boolean } = {}) {
  const writes: { table: string; kind: "update" | "delete"; row?: Row; filters: string[] }[] = [];
  const bans: string[] = [];
  const client = {
    auth: {
      admin: {
        async updateUserById(id: string) {
          bans.push(id);
          return { data: { user: { id } }, error: null };
        },
      },
    },
    from(table: string) {
      const filters: string[] = [];
      const all = (tables as Record<string, Row[] | undefined>)[table] ?? [];
      let rows = [...all];
      let write: Row | null = null;
      let remove = false;
      const result = () => {
        if (table === "card_comments" && options.noCardComments) {
          return { data: null, error: { code: "42P01", message: 'relation "public.card_comments" does not exist' } };
        }
        if (write) for (const row of rows) Object.assign(row, write);
        if (remove) for (const row of rows) all.splice(all.indexOf(row), 1);
        return { data: rows, error: null };
      };
      const query = {
        select: () => query,
        order: () => query,
        update(row: Row) {
          write = row;
          writes.push({ table, kind: "update", row, filters });
          return query;
        },
        delete() {
          remove = true;
          writes.push({ table, kind: "delete", filters });
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push(`${column}=${String(value)}`);
          rows = rows.filter((row) => row[column] === value);
          return query;
        },
        in(column: string, values: unknown[]) {
          rows = rows.filter((row) => values.includes(row[column]));
          return query;
        },
        is(column: string, value: null) {
          rows = rows.filter((row) => row[column] == value);
          return query;
        },
        async maybeSingle() {
          const { data, error } = result();
          return { data: data?.[0] ?? null, error };
        },
        then(resolve: (value: { data: Row[] | null; error: unknown }) => unknown) {
          return Promise.resolve(result()).then(resolve);
        },
      };
      return query;
    },
  };
  return { client: client as unknown as SupabaseClient, writes, bans, tables };
}

const asMod = (admin: { client: SupabaseClient }) => ({ getUserId: async () => MOD, createAdmin: () => admin.client, adminIds: MOD });

const report = (id: string, target_type: string, target_id: string, reported_user_id: string): Row => ({
  id,
  reporter_id: REPORTER,
  target_type,
  target_id,
  reported_user_id,
  reason: "harassment",
  details: "Keeps calling people names",
  status: "open",
  created_at: "2026-12-09T10:00:00.000Z",
});

const tables = (): Tables => ({
  reports: [report("r1", "card_comment", COMMENT, WRITER), report("r2", "card_comment", GONE_COMMENT, WRITER), report("r3", "post", "p1", WRITER)],
  card_comments: [{ id: COMMENT, card_id: CARD, user_id: WRITER, body: "Nobody wants this junk card." }],
  cards: [{ id: CARD, user_id: OWNER }],
  // The card's owner is neither the reporter nor the reported account: looked up separately.
  profiles: [
    { id: REPORTER, username: "riley" },
    { id: WRITER, username: "kev" },
    { id: OWNER, username: "sam" },
  ],
  posts: [{ id: "p1", content: "A post", user_id: WRITER }],
});

describe("a reported card comment in the admin reports list", () => {
  const NOW = Date.parse("2026-12-09T12:00:00.000Z");
  const page = read("app/(app)/admin/reports/page.tsx");

  it("shows the comment, who wrote it, who reported it, whose card it is on, and links to the card", async () => {
    const rows = await loadOpenReports(NOW, asMod(fakeAdmin(tables())));
    const row = rows.find((item) => item.id === "r1")!;
    assert.equal(row.targetType, "card_comment");
    assert.equal(row.preview, "Nobody wants this junk card.");
    assert.equal(row.reported, "@kev");
    assert.equal(row.reporter, "@riley");
    assert.equal(row.context, "On @sam's card");
    assert.equal(row.href, `/u/sam/cards/${CARD}`);
    assert.equal(row.reason, "Harassment or bullying");
    assert.equal(row.details, "Keeps calling people names");
    assert.deepEqual([row.canDelete, row.canModeratePost, row.canHideVouch, row.canRemoveVouchReply], [true, false, false, false]);
  });

  it("draws that context, names the target a card comment, and offers Delete comment", () => {
    assert.match(page, /\{report\.context \? <p[^>]*>\{report\.context\}<\/p> : null\}/);
    assert.match(page, /report\.targetType\.replace\("_", " "\)/);
    assert.match(page, /deleteLabel=\{report\.targetType === "card_comment" \? "Delete comment" : undefined\}/);
    assert.match(read("components/report-actions.tsx"), /\{deleteLabel \?\? \(canModeratePost \? "Delete post" : "Delete reply"\)\}/);
  });

  it("shows a comment that has since been deleted as unavailable, with nothing to delete", async () => {
    const rows = await loadOpenReports(NOW, asMod(fakeAdmin(tables())));
    const gone = rows.find((item) => item.id === "r2")!;
    assert.deepEqual([gone.preview, gone.context, gone.href, gone.canDelete], [null, null, null, false]);
    assert.equal(gone.reported, "@kev", "still says who it was about");
  });

  it("still loads, and leaves other reports alone, where there is no card_comments table", async () => {
    const rows = await loadOpenReports(NOW, asMod(fakeAdmin(tables(), { noCardComments: true })));
    assert.equal(rows.length, 3);
    assert.deepEqual([rows[0]?.preview, rows[0]?.href, rows[0]?.canDelete], [null, null, false]);
    const post = rows.find((item) => item.id === "r3")!;
    assert.deepEqual([post.preview, post.context, post.href, post.canModeratePost, post.canDelete], ["A post", null, "/posts/p1", true, true]);
  });

  it("is moderators only", async () => {
    const admin = fakeAdmin(tables());
    await assert.rejects(loadOpenReports(NOW, { getUserId: async () => REPORTER, createAdmin: () => admin.client, adminIds: MOD }));
    await assert.rejects(deleteReportedTarget("r1", { getUserId: async () => REPORTER, createAdmin: () => admin.client, adminIds: MOD }));
    assert.equal(admin.writes.length, 0);
  });

  it("deletes the reported comment and marks the report actioned", async () => {
    const admin = fakeAdmin(tables());
    assert.deepEqual(await deleteReportedTarget("r1", asMod(admin)), {});
    assert.deepEqual(admin.writes[0], { table: "card_comments", kind: "delete", filters: [`id=${COMMENT}`] });
    assert.equal(admin.tables.card_comments?.length, 0);
    assert.equal(admin.writes[1]?.table, "reports");
    assert.equal(admin.writes[1]?.row?.status, "actioned");
    assert.equal(admin.writes.length, 2, "nothing else is touched");
  });

  it("suspends the comment's real writer, and says so when the comment is gone", async () => {
    const ok = fakeAdmin(tables());
    assert.deepEqual(await suspendReportedUser("r1", asMod(ok)), {});
    assert.deepEqual(ok.bans, [WRITER]);
    const gone = fakeAdmin(tables());
    assert.deepEqual(await suspendReportedUser("r2", asMod(gone)), { error: SUSPEND_COMMENT_GONE });
    assert.deepEqual(gone.bans, []);
  });
});

describe("the database change for card comment reports", () => {
  const MIGRATION = "supabase/migrations/20261209130000_report_card_comments.sql";
  const UNDO = "supabase/undo/20261209130000_report_card_comments_undo.sql";
  const sql = read(MIGRATION);
  const undo = read(UNDO);

  it("is an unapplied migration with a rollback note, and has no begin or commit of its own", () => {
    assert.ok(sql.startsWith("-- UNAPPLIED. Needs review before running.\n"));
    assert.match(sql, /^-- ROLLBACK: supabase\/undo\/20261209130000_report_card_comments_undo\.sql/m);
    assert.ok(undo.startsWith("-- UNDO. Do not run without Donnie's OK.\n"));
    for (const file of [sql, undo]) {
      assert.doesNotMatch(file, /^\s*(begin|commit|start transaction|rollback)\s*;/im);
      assert.match(file, /^set local lock_timeout = '5s';$/m);
    }
  });

  it("only adds the one target type and the one case", () => {
    assert.match(sql, /check \(target_type in \('post', 'reply', 'user', 'vouch', 'vouch_reply', 'card_comment'\)\);/);
    assert.match(sql, /when 'card_comment' then\s+select cc\.user_id into author from public\.card_comments as cc where cc\.id = target;/);
    assert.match(sql, /new\.reported_user_id := author;/);
    // No tables, columns, policies, grants or row changes.
    const code = sql.replace(/^--.*$/gm, "");
    assert.doesNotMatch(code, /create table|alter table (?!public\.reports\b)|add column|drop table|create policy|\bgrant\b|\brevoke\b|\bdelete from\b|\bupdate\b|\binsert into\b/i);
    // The rest of the function is the vouches one, word for word.
    const body = (text: string) => /create or replace function private\.set_report_target\(\)[\s\S]*?\$function\$;/.exec(text)?.[0] ?? "";
    const withoutCase = body(sql).replace(/    when 'card_comment' then\n.*\n/, "");
    assert.equal(withoutCase, body(read("supabase/migrations/20261127200000_vouches.sql")));
    assert.equal(body(undo), withoutCase, "the undo puts that same body back");
    assert.match(undo, /check \(target_type in \('post', 'reply', 'user', 'vouch', 'vouch_reply'\)\);/);
  });
});
