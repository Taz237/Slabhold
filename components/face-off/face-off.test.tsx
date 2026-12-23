import "@/lib/test/dom-installed";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ranksOf } from "@/components/face-off/boards";
import { FaceOffView } from "@/components/face-off/face-off-view";
import type { FaceCard, FaceOffDay, Matchup, Side } from "@/lib/face-off/game";

const card = (n: number, extra: Partial<FaceCard> = {}): FaceCard => ({ id: `c${n}`, href: `/u/p/cards/c${n}`, player: `Player ${n}`, yearLabel: "2024", setName: "Prizm", cardNumber: "1", parallel: "Base", serialRun: null, isRookie: false, isAuto: false, isRelic: false, grade: "", accent: "#888888", imageUrl: "x.jpg", owner: { id: `o${n}`, username: `p${n}` }, ...extra });
const pair = (n: number, extra: Partial<Matchup> = {}): Matchup => ({ id: `m${n}`, slot: n, a: card(n * 2 - 1), b: card(n * 2), mine: null, owned: null, votes: null, ...extra });
const day = (extra: Partial<FaceOffDay> = {}): FaceOffDay => ({ day: "2026-12-23", endsAt: "2099-01-01T05:00:00Z", ready: true, signedIn: true, matchups: [pair(1), pair(2)], days: ["2026-12-22"], ...extra });

let root: Root | null = null;
let host: HTMLElement;
type Sent = { matchupId: string; side: Side };
let sent: Sent[] = [];
const wait = (ms = 0) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });

async function show(initial: FaceOffDay, reply: (pick: Sent) => unknown = ({ side }) => ({ ok: true, side, votes: { a: 6, b: 4 }, saved: true })) {
  sent = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).includes("/run")) return Response.json({ cards: Array.from({ length: 4 }, (_, n) => card(50 + n)) });
    const pick = JSON.parse(String(init?.body)) as Sent;
    sent.push(pick);
    return Response.json(reply(pick));
  }) as typeof fetch;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(FaceOffView, { initial, initialTab: "play" })));
  await wait();
}
const button = (name: string) => {
  const found = [...host.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent ?? "").startsWith(name));
  assert.ok(found, `${name} in: ${host.textContent}`);
  return found;
};
const tap = async (name: string) => { await act(async () => button(name).click()); await wait(); };
const line = () => host.querySelector("[data-face-line]")?.textContent ?? "";

afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
  window.localStorage.clear();
});

describe("Face-off on screen", () => {
  it("shows no numbers until you pick, then the votes, then the next pair and the recap", async () => {
    await show(day());
    assert.doesNotMatch(host.textContent!, /%|picks/);
    await tap("Pick Player 1");
    assert.deepEqual(sent, [{ matchupId: "m1", side: "a" }]);
    assert.match(host.textContent!, /60%.*40%/);
    assert.match(line(), /Most collectors are with you/);
    assert.equal(host.querySelector("[data-seam]")?.getAttribute("data-seam"), "0.60");
    await wait(500);
    await tap("Next pair");
    await tap("Pick Player 4");
    await wait(500);
    await tap("See how you did");
    assert.match(host.textContent!, /You're with the crowd on 1 of 2/);
    assert.match(host.textContent!, /2 days in a row/);
  });

  it("a second tap can't change a pick or skip the result", async () => {
    await show(day());
    await tap("Pick Player 1");
    await act(async () => host.querySelectorAll<HTMLButtonElement>("[data-face-stage] button")[2].click());
    assert.equal(sent.length, 1);
    assert.match(line(), /Most collectors/);
  });

  it("a refused pick is taken back and says why", async () => {
    await show(day(), () => ({ ok: false, error: "One of those cards isn't public anymore." }));
    await tap("Pick Player 1");
    assert.match(line(), /isn't public anymore/);
    assert.ok(button("Pick Player 1"));
  });

  it("a pick from another device stands", async () => {
    await show(day(), () => ({ ok: true, side: "b", votes: { a: 2, b: 1 }, saved: true }));
    await tap("Pick Player 1");
    assert.equal(host.querySelector("[data-face-stage]")?.getAttribute("data-picked"), "b");
  });

  it("an owner watches their own card and never votes on it", async () => {
    await show(day({ matchups: [pair(1, { owned: "a", votes: { a: 1, b: 3 } }), pair(2)] }));
    assert.match(line(), /Your card is up. It's behind, 1 of 4/);
    await act(async () => host.querySelector<HTMLButtonElement>("[data-face-stage] button")!.click());
    assert.equal(sent.length, 0);
  });

  it("a visitor's picks stay on the phone and are sent once they log in", async () => {
    await show(day({ signedIn: false, days: [] }), () => ({ ok: true, side: null, votes: { a: 0, b: 0 }, saved: false }));
    await tap("Pick Player 1");
    assert.match(line(), /Nobody has picked yet. Sign up and go first/);
    assert.deepEqual(JSON.parse(window.localStorage.getItem("slabhold.face-off")!).picks, { m1: "a" });
    const kept = window.localStorage.getItem("slabhold.face-off")!;
    await act(async () => root!.unmount());
    host.remove();
    window.localStorage.setItem("slabhold.face-off", kept);
    await show(day());
    await wait();
    assert.deepEqual(sent, [{ matchupId: "m1", side: "a" }]);
    assert.equal(window.localStorage.getItem("slabhold.face-off"), null);
    assert.ok(button("Pick Player 3"), "carries on at the second pair");
  });

  it("before the votes table exists Winner stays is the game, down to one champion", async () => {
    await show(day({ ready: false, matchups: [] }));
    assert.match(host.textContent!, /The daily five is on the way/);
    for (let round = 0; round < 3; round += 1) {
      await act(async () => host.querySelector<HTMLButtonElement>("[data-face-stage] button")!.click());
      await wait(420);
    }
    assert.match(host.textContent!, /Your champion.*Player 50.*Held off the last 3 cards/);
    assert.equal(sent.length, 0);
  });

  it("lopsided votes never push the line through a number", async () => {
    await show(day(), ({ side }) => ({ ok: true, side, votes: { a: 1, b: 99 }, saved: true }));
    await tap("Pick Player 1");
    assert.equal(host.querySelector("[data-seam]")?.getAttribute("data-seam"), "0.32");
    assert.match(host.textContent!, /1%.*99%/);
  });

  it("ties share a place", () => assert.deepEqual(ranksOf([9, 7, 7, 3]), [1, 2, 2, 4]));

  it("keeps words we never use off the screen", () => {
    for (const file of ["stage", "play", "run", "boards", "wall", "face-off-view"]) {
      const text = readFileSync(`components/face-off/${file}.tsx`, "utf8");
      assert.doesNotMatch(text, /\b(?:best|free|number one|A\.?I|teal|eBay|flip)\b/i, file);
    }
  });
});
