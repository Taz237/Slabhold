import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InvitedLine } from "@/components/invite/invited-line";
import { invitedLine } from "@/lib/invites/count";

function html(count: number | null | undefined) {
  return renderToStaticMarkup(createElement(InvitedLine, { count }));
}

function text(markup: string) {
  return markup.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

describe("the profile's invited line", () => {
  it("reads Invited 5 collectors", () => {
    assert.equal(text(html(5)), "Invited 5 collectors");
    assert.equal(invitedLine(5)?.text, "Invited 5 collectors");
  });

  it("uses the singular at 1", () => {
    assert.equal(text(html(1)), "Invited 1 collector");
  });

  it("draws nothing under 1, or without a count", () => {
    for (const count of [0, -2, null, undefined, Number.NaN]) {
      assert.equal(html(count), "", String(count));
      assert.equal(invitedLine(count), null);
    }
  });

  it("shows a whole number", () => {
    assert.equal(text(html(12.9)), "Invited 12 collectors");
  });

  it("is 14px text in brand violet, with a decorative icon and no teal", () => {
    const markup = html(5);
    assert.match(markup, /class="[^"]*\btext-sm\b/);
    assert.doesNotMatch(markup, /text-(10|11|12)\b|text-xs\b/);
    assert.match(markup, /text-violet-600/);
    assert.match(markup, /<svg[^>]*aria-hidden="true"/);
    assert.doesNotMatch(markup, /teal|emerald|cyan/i);
    assert.match(markup, /tabular-nums/);
  });

  it("sits on the profile under the vouches line, from the server's count for that profile", () => {
    const view = readFileSync(join(process.cwd(), "components/profile-view.tsx"), "utf8");
    const trust = view.indexOf("<TrustLine");
    const invited = view.indexOf("<InvitedLine");
    assert.ok(trust > -1 && invited > trust, "InvitedLine follows TrustLine");
    assert.match(view, /invited\.username\.toLowerCase\(\) === profile\.username\.toLowerCase\(\)/);
    for (const page of ["app/(app)/u/[username]/page.tsx", "app/(app)/profile/page.tsx"]) {
      const source = readFileSync(join(process.cwd(), page), "utf8");
      assert.match(source, /loadInvitedCount\(/, page);
      assert.match(source, /invited=\{invited\}/, page);
    }
  });

  it("reads the count on the server only, and never for a test or review account", () => {
    const source = readFileSync(join(process.cwd(), "lib/invites/profile-count.ts"), "utf8");
    assert.match(source, /^import "server-only";/);
    assert.match(source, /isTestAccount\(username\) \|\| isReviewAccount\(username\)/);
    assert.match(source, /is_test === true/);
    assert.match(source, /\.eq\("inviter_id", profile\.id\)/);
    // Only the count: no invitee ids leave the server.
    assert.match(source, /head: true/);
    assert.doesNotMatch(source, /invitee_id/);
  });
});
