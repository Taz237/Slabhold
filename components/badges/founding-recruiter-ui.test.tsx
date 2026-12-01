import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { installDom } from "@/lib/test/dom";
import { Badge, badgeLabel } from "./badge";
import { BadgeRevealView, nextStepLabel } from "./badge-reveal";
import { ProfileBadgeStrip } from "./profile-badge-strip";
import type { BadgeReveal } from "@/lib/badges/reveal";
import { INVITES_TAB } from "@/lib/leaderboard/rules";
import { boardHtml, pageModel, render, row, snap } from "@/lib/test/leaderboard-view";
import type { InvitesSlice } from "@/lib/leaderboard/invites-board";

const { state } = installDom();

let root: Root | null = null;

beforeEach(() => {
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  state.reducedMotion = false;
});

function mount(element: ReactNode) {
  act(() => root!.render(element));
}

const founding: BadgeReveal = {
  headline: { id: "b1", category: "founding-collector", tier: "legendary", earnedAt: "2026-12-01T15:00:00.000Z" },
  title: "Founding collector unlocked",
  next: null,
  others: [{ id: "b2", category: "recruiter", tier: "bronze" }],
  ids: ["b1", "b2"],
};

const BANNED = /\b(best|free|ai|number one|flip|mail)\b/i;

describe("founding collector in the badge reveal", () => {
  it("names the badge with no tier, says how it was earned, and lists Recruiter under it", () => {
    mount(createElement(BadgeRevealView, { reveal: founding, pinned: [], username: "ada", onClose() {} }));
    const dialog = document.querySelector("[role='dialog']");
    assert.ok(dialog);
    assert.equal(dialog.querySelector("h2")?.textContent, "Founding collector");
    const copy = dialog.textContent ?? "";
    assert.match(copy, /Joined before Feb 1, 2027 and added a first card/);
    assert.match(copy, /No tiers to chase\. Yours for good\./);
    assert.doesNotMatch(copy, /Top tier\. Nothing left to chase here\./);
    assert.match(copy, /Also earned/);
    assert.match(copy, /Bronze Recruiter/);
    assert.doesNotMatch(copy, BANNED);
  });

  it("draws the purple crest with the founding icon, and purple sparks", () => {
    mount(createElement(BadgeRevealView, { reveal: founding, pinned: [], onClose() {} }));
    const badge = document.querySelector("[data-reveal-badge] [data-badge]");
    assert.equal(badge?.getAttribute("data-badge"), "founding-collector:legendary");
    const sources = [...(badge?.querySelectorAll("img") ?? [])].map((img) => img.getAttribute("src"));
    assert.deepEqual(sources, ["/badges/frames/frame-legendary.svg", "/badges/icons/icon-founding-collector.svg"]);
    const sparks = document.querySelector<HTMLElement>(".badge-reveal-sparks");
    assert.equal(sparks?.style.getPropertyValue("--spark"), "#E9D5FF");
  });

  it("can be pinned from the reveal", async () => {
    const saves: string[][] = [];
    mount(
      createElement(BadgeRevealView, {
        reveal: founding,
        pinned: [],
        savePins: async (pins: readonly string[]) => {
          saves.push([...pins]);
          return { ok: true as const };
        },
        onClose() {},
      }),
    );
    const pin = [...document.querySelectorAll("button")].find((node) => node.textContent === "Pin to profile");
    assert.ok(pin);
    await act(async () => {
      pin.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(saves, [["founding-collector:legendary"]]);
  });

  it("stays still with Reduce Motion", () => {
    state.reducedMotion = true;
    mount(createElement(BadgeRevealView, { reveal: founding, pinned: [], onClose() {} }));
    assert.equal(document.querySelector(".badge-reveal-sparks"), null);
    assert.equal(document.querySelector(".badge-reveal-in"), null);
    assert.equal(document.querySelector("h2")?.textContent, "Founding collector");
  });

  it("keeps the top-tier line for a Legendary Recruiter and the next step below it", () => {
    assert.equal(nextStepLabel(null, "legendary", "recruiter"), "Top tier. Nothing left to chase here.");
    assert.equal(nextStepLabel("1 / 5 invites to Gold", "bronze", "recruiter"), "1 of 5 invites to Gold");
  });
});

describe("the new badges' names", () => {
  it("reads Founding collector with no tier, and Recruiter with one", () => {
    assert.equal(badgeLabel("founding-collector", "legendary"), "Founding collector");
    assert.equal(badgeLabel("founding-collector", "legendary", true), "Founding collector, locked");
    assert.equal(badgeLabel("recruiter", "gold"), "Recruiter, Gold");
    const markup = renderToStaticMarkup(createElement(Badge, { category: "recruiter", tier: "bronze", size: 64 }));
    assert.match(markup, /aria-label="Recruiter, Bronze"/);
    assert.match(markup, /\/badges\/icons\/icon-recruiter\.svg/);
    assert.match(markup, /width="64" height="64"/);
  });

  it("says Early member under a pinned Founding collector, in purple", () => {
    const markup = renderToStaticMarkup(
      createElement(ProfileBadgeStrip, {
        view: { kind: "strip", pins: [{ category: "founding-collector", tier: "legendary" }], more: 0 },
        badgesHref: "/u/ada/badges",
      }),
    );
    assert.match(markup, /Founding collector/);
    assert.match(markup, /text-violet-700[^>]*>Early member</);
    assert.doesNotMatch(markup, />Legendary</);
  });
});

describe("Founding collector's name in the pinned rows", () => {
  it("wraps to two lines on Achievements and is never cut to one", () => {
    const source = readFileSync(join(process.cwd(), "components/badges/achievements-view.tsx"), "utf8");
    const at = source.indexOf('<ul className="mt-3 grid grid-cols-3 items-start gap-2">');
    assert.ok(at > -1, "pinned grid, tops aligned");
    const row = source.slice(at, source.indexOf("</ul>", at));
    assert.match(row, /line-clamp-2 w-full text-13 leading-\[1\.2\] font-semibold text-balance break-words/);
    assert.doesNotMatch(row, /truncate text-13/);
  });

  it("wraps in the pinned strip too", () => {
    const markup = renderToStaticMarkup(
      createElement(ProfileBadgeStrip, {
        view: { kind: "strip", pins: [{ category: "founding-collector", tier: "legendary" }], more: 0 },
        badgesHref: "/u/ada/badges",
      }),
    );
    assert.match(markup, /line-clamp-2[^"]*"[^>]*>Founding collector</);
    assert.match(markup, /min-h-\[5\.5rem\]/);
  });
});

describe("the Invites board in the leaderboard view", () => {
  function slice(rows: InvitesSlice["rows"]): InvitesSlice {
    return { start: "2026-10-01T04:00:00.000Z", end: "2026-11-01T04:00:00.000Z", label: "October", resetLabel: "Nov 1", rows };
  }

  function page(rows: InvitesSlice["rows"], viewer: string | null = null) {
    return render(pageModel({ ...snap({}), invites: slice(rows) }, viewer));
  }

  const four = [row("ada", 6), row("bo", 4), row("cy", 2), row("di", 1)];

  it("adds an Invites tab after the weekly boards", () => {
    const markup = page(four);
    const tabs = [...markup.matchAll(/id="tab-([a-z-]+)"/g)].map((match) => match[1]);
    assert.equal(tabs.at(-1), "invites");
    assert.equal(tabs.length, 4);
    assert.match(markup, /href="\/leaderboard\?board=invites"/);
  });

  it("says it runs by the month, with the podium and the rank rows", () => {
    const board = boardHtml(page(four), "invites");
    assert.match(board, /data-board-period=""/);
    assert.match(board, /Top inviters, <!-- -->October|Top inviters, October/);
    assert.match(board, /Resets Nov 1/);
    assert.match(board, /--lb-accent:#8B5CF6/);
    assert.match(board, /Name ada/);
    assert.match(board, /data-rank="4"/);
    assert.match(board, /invites/);
    assert.doesNotMatch(board, />New</, "nobody is New on a monthly board");
    assert.doesNotMatch(board, /teal|emerald/i);
  });

  it("uses 13px or larger for the board's own period line", () => {
    const board = boardHtml(page(four), "invites");
    const line = board.slice(board.indexOf("data-board-period"), board.indexOf("</p>", board.indexOf("data-board-period")));
    assert.match(line, /text-15/);
    assert.match(line, /text-13/);
    assert.doesNotMatch(line, /text-(10|11|12)\b|text-xs\b/);
  });

  it("shows a designed empty board with the invite step", () => {
    const board = boardHtml(page([]), "invites");
    assert.match(board, /data-open-spots="3"/);
    assert.match(board, /3 open spots/);
    assert.match(board, /Invite a collector to join/);
    assert.match(board, /href="\/settings\/invite"/);
  });

  it("gives the signed-in viewer their spot with Invite, and no rank image to share", () => {
    const unranked = boardHtml(page(four, "zed"), "invites");
    assert.match(unranked, /data-your-spot=""/);
    assert.match(unranked, /href="\/settings\/invite"[^>]*>Invite</);
    const ranked = boardHtml(page(four, "bo"), "invites");
    assert.match(ranked, /data-your-spot=""/);
    assert.doesNotMatch(ranked, /share-image\/leaderboard-rank/);
  });

  it("leaves the weekly boards' share in place", () => {
    const markup = render(pageModel({ ...snap({ "rising-collectors": [row("bo", 3), row("ada", 5)] }), invites: slice(four) }, "bo"));
    assert.match(boardHtml(markup, "rising-collectors"), /data-your-spot=""/);
  });

  it("lists the Invites rules in the rules sheet, with no banned words", () => {
    const markup = page(four);
    for (const line of INVITES_TAB.howTo) {
      assert.ok(markup.includes(line.replace(/'/g, "&#x27;")), line);
      assert.doesNotMatch(line, BANNED, line);
    }
  });

  it("says under the board that it is opt-in, as one 44px link to the switch", () => {
    const board = boardHtml(page(four), "invites");
    const at = board.indexOf("data-invites-opt-in");
    assert.ok(at > -1);
    const note = board.slice(board.lastIndexOf("<a", at), board.indexOf("</a>", at));
    assert.match(note, /Only collectors who turned on Show me on leaderboards appear here\./);
    assert.match(note, /href="\/settings\/privacy"/);
    assert.match(note, /min-h-11/);
    assert.match(note, /text-13/);
    assert.doesNotMatch(boardHtml(page(four), "most-cards-added"), /data-invites-opt-in/);
  });

  it("has no Invites board on Last week", () => {
    const markup = render(pageModel({ ...snap({}), invites: slice(four) }, null, "previous"));
    assert.doesNotMatch(markup, /data-board="invites"/);
    assert.doesNotMatch(markup, /id="tab-invites"/);
  });
});
