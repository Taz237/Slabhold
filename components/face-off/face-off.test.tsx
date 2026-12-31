import "@/lib/test/dom-installed";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ranksOf } from "@/components/face-off/boards";
import { FaceOffView } from "@/components/face-off/face-off-view";
import { FaceOffResults } from "@/components/face-off/results-view";
import { SocialContext } from "@/components/social-provider";
import type { FaceCard, FaceOffDay, Matchup, Side } from "@/lib/face-off/game";
import type { DayResults, ResultPair } from "@/lib/face-off/results";

const card = (n: number, extra: Partial<FaceCard> = {}): FaceCard => ({ id: `c${n}`, href: `/u/p/cards/c${n}`, player: `Player ${n}`, yearLabel: "2024", setName: "Prizm", cardNumber: "1", parallel: "Base", serialRun: null, isRookie: false, isAuto: false, isRelic: false, grade: "", accent: "#888888", imageUrl: "x.jpg", owner: { id: `o${n}`, username: `p${n}` }, ...extra });
const pair = (n: number, extra: Partial<Matchup> = {}): Matchup => ({ id: `m${n}`, slot: n, a: card(n * 2 - 1), b: card(n * 2), mine: null, owned: null, votes: null, ...extra });
let people = 0;
/** A new person each time: the page remembers this visit's picks per person. */
const day = (extra: Partial<FaceOffDay> = {}): FaceOffDay => ({ day: "2026-12-23", endsAt: "2099-01-01T05:00:00Z", ready: true, viewerId: `viewer-${(people += 1)}`, matchups: [pair(1), pair(2)], days: ["2026-12-22"], ...extra });

let root: Root | null = null;
let host: HTMLElement;
type Sent = { matchupId: string; side: Side };
let sent: Sent[] = [];
const wait = (ms = 0) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });

async function show(initial: FaceOffDay, reply: (pick: Sent) => unknown = ({ side }) => ({ ok: true, side, votes: { a: 6, b: 4 }, saved: true })) {
  sent = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).includes("/boards")) return Response.json({ players: [], cards: [], collectors: [], optedIn: false });
    if (String(url).includes("/run")) return Response.json({ cards: Array.from({ length: 4 }, (_, n) => card(50 + n)) });
    const pick = JSON.parse(String(init?.body)) as Sent;
    sent.push(pick);
    return Response.json(reply(pick));
  }) as typeof fetch;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(SocialContext.Provider, { value: { user: null, blockedIds: [] } as never }, createElement(FaceOffView, { initial, initialTab: "play" }))));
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
    assert.match(line(), /Most picks are with you/);
    assert.equal(host.querySelector("[data-seam]")?.getAttribute("data-seam"), "0.60");
    await wait(500);
    await tap("Next pair");
    await wait(500);
    await tap("Pick Player 4");
    await wait(500);
    await tap("See how you did");
    assert.match(host.textContent!, /You're with the crowd on 1 of 2/);
    assert.match(host.textContent!, /2 days in a row/);
  });

  it("loads the next pair's two photos while this pair is on screen, and nothing past it", async () => {
    const asked: string[] = [];
    const make = document.createElement.bind(document);
    const src = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, "src")!;
    document.createElement = ((tag: string, options?: ElementCreationOptions) => {
      const node = make(tag, options);
      // Photos React draws are given their address with setAttribute. These are the ones asked for ahead.
      if (tag === "img") Object.defineProperty(node, "src", { configurable: true, get: () => src.get!.call(node), set: (value: string) => { asked.push(value); src.set!.call(node, value); } });
      return node;
    }) as typeof document.createElement;
    const photo = (n: number, extra: Partial<Matchup> = {}) => pair(n, { a: card(n * 2 - 1, { imageUrl: `a${n}.jpg` }), b: card(n * 2, { imageUrl: `b${n}.jpg` }), ...extra });
    try {
      await show(day({ matchups: [photo(1), photo(2, { mine: "a", votes: { a: 1, b: 0 } }), photo(3), photo(4)] }));
      const ahead = () => asked.filter((url) => !/[ab]1\.jpg$/.test(url));
      assert.deepEqual(ahead(), ["a3.jpg", "b3.jpg"], "the next pair to play, not one already picked");
      await tap("Pick Player 1");
      assert.deepEqual(ahead(), ["a3.jpg", "b3.jpg"], "asked for once");
      await wait(500);
      await tap("Next pair");
      assert.ok(ahead().includes("a4.jpg") && ahead().includes("b4.jpg"));
    } finally {
      document.createElement = make;
    }
  });

  it("a second tap can't change a pick or skip the result", async () => {
    await show(day());
    await tap("Pick Player 1");
    await act(async () => host.querySelectorAll<HTMLButtonElement>("[data-face-stage] button")[2].click());
    assert.equal(sent.length, 1);
    assert.match(line(), /Most picks/);
  });

  it("a refused pick is taken back and says why", async () => {
    await show(day(), () => ({ ok: false, error: "Couldn't save that pick. Try again.", then: "retry" }));
    await tap("Pick Player 1");
    assert.match(line(), /Couldn't save that pick/);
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
    await show(day({ viewerId: null, days: [] }), () => ({ ok: true, side: null, votes: { a: 0, b: 0 }, saved: false }));
    await tap("Pick Player 1");
    assert.match(line(), /First pick in.*1 pick with yours/);
    assert.deepEqual(JSON.parse(window.localStorage.getItem("slabhold.face-off")!).picks, { m1: "a" });
    const kept = window.localStorage.getItem("slabhold.face-off")!;
    await act(async () => root!.unmount());
    host.remove();
    window.localStorage.setItem("slabhold.face-off", kept);
    await show(day());
    await wait();
    assert.deepEqual(sent, [{ matchupId: "m1", side: "a" }]);
    assert.deepEqual(JSON.parse(window.localStorage.getItem("slabhold.face-off")!).picks, {});
    assert.ok(button("Pick Player 3"), "carries on at the second pair");
  });

  it("picks that couldn't be sent after logging in stay for next time", async () => {
    window.localStorage.setItem("slabhold.face-off", JSON.stringify({ day: "2026-12-23", picks: { m1: "a", m2: "b" }, watched: [] }));
    await show(day(), ({ matchupId, side }) => (matchupId === "m1" ? { ok: true, side, votes: { a: 1, b: 0 }, saved: true } : { ok: false, error: "x", then: "retry" }));
    await wait();
    assert.deepEqual(JSON.parse(window.localStorage.getItem("slabhold.face-off")!).picks, { m2: "b" });
  });

  it("a pick that wasn't saved never looks saved", async () => {
    await show(day(), () => ({ ok: true, side: null, votes: { a: 3, b: 1 }, saved: false }));
    await tap("Pick Player 1");
    assert.match(line(), /Couldn't save that pick/);
    assert.doesNotMatch(host.textContent!, /picks/);
  });

  it("a page drawn signed out still counts a saved pick once", async () => {
    await show(day({ day: "2026-12-21", viewerId: null }), ({ side }) => ({ ok: true, side, votes: { a: 1, b: 0 }, saved: true }));
    await tap("Pick Player 1");
    assert.deepEqual([...host.querySelectorAll(".face-figure")].map((item) => item.textContent), ["1", "0"]);
  });

  it("a visitor's line, count and numbers all agree", async () => {
    await show(day({ viewerId: null }), () => ({ ok: true, side: null, votes: { a: 1, b: 1 }, saved: false }));
    await tap("Pick Player 1");
    assert.match(line(), /2 of 3 picked this one.*3 picks with yours/);
    assert.deepEqual([...host.querySelectorAll(".face-figure")].map((item) => item.textContent), ["2", "1"]);
  });

  it("a pair that can't be played any more steps aside", async () => {
    await show(day(), () => ({ ok: false, error: "One of those cards isn't public anymore.", then: "skip" }));
    await tap("Pick Player 1");
    assert.match(line(), /isn't public anymore/);
    assert.ok(button("Pick Player 3"));
  });

  it("a double tap never picks on the next pair", async () => {
    await show(day());
    await tap("Pick Player 1");
    await wait(500);
    const first = () => host.querySelector<HTMLButtonElement>("[data-face-stage] button")!;
    await act(async () => first().click());
    await act(async () => first().click());
    assert.equal(sent.length, 1);
    assert.ok(button("Pick Player 3"));
  });

  it("arrow keys pick on Play only, and never from a held key", async () => {
    await show(day());
    const press = (init: KeyboardEventInit) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", init)));
    await tap("Leaderboard");
    await press({ key: "ArrowRight" });
    await tap("Play");
    await press({ key: "ArrowRight", repeat: true });
    assert.equal(sent.length, 0);
    await press({ key: "ArrowRight" });
    assert.deepEqual(sent, [{ matchupId: "m1", side: "b" }]);
  });

  it("Back from a card keeps what you picked", async () => {
    const same = day();
    await show(same);
    await tap("Pick Player 1");
    await act(async () => root!.unmount());
    host.remove();
    await show(same);
    assert.ok(button("Pick Player 3"));
    assert.equal(sent.length, 0);
  });

  it("a day that ended brings in the new five", async () => {
    await show(day(), () => ({ ok: false, error: "That day is over. Here are today's five.", then: "reload" }));
    const plain = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => (init?.method ? plain(url, init) : Response.json(day({ day: "2026-12-24", matchups: [pair(8)] })))) as typeof fetch;
    await tap("Pick Player 1");
    await wait();
    assert.ok(button("Pick Player 15"));
  });

  it("someone who isn't on the boards is told, and what turning it on does", async () => {
    await show(day());
    await tap("Leaderboard");
    assert.match(host.textContent!, /These spots are open.*counts once three people have picked/);
    await tap("Players");
    assert.match(host.textContent!, /You're not shown here.*It can also put your public cards on the Value board/);
    assert.ok(button("Show me"));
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

describe("Face-off results on screen", () => {
  const three = { a: 8, b: 3 };
  const results = (matchups: ResultPair[], extra: Partial<DayResults> = {}): DayResults => ({ day: "2026-12-23", latest: true, viewerId: "v", matchups, ...extra });
  async function showResults(value: DayResults) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(FaceOffResults, { results: value })));
  }

  it("points at yesterday on the way in, steps aside after the first pair, and is back on the recap", async () => {
    const teaser = { day: "2026-12-22", title: "You called 4 of 5", detail: "Yesterday's results are in", art: [card(9), card(10)] };
    await show(day({ teaser }));
    const link = () => host.querySelector<HTMLAnchorElement>("[data-face-teaser]");
    assert.equal(link()?.getAttribute("href"), "/face-off/results/2026-12-22");
    assert.match(link()!.textContent!, /You called 4 of 5.*Yesterday's results are in/);
    await tap("Pick Player 1");
    assert.ok(link(), "a tap never moves the cards");
    await wait(500);
    await tap("Next pair");
    assert.equal(link(), null);
    await wait(500);
    await tap("Pick Player 3");
    await wait(500);
    await tap("See how you did");
    assert.ok(link());
    await act(async () => root!.unmount());
    host.remove();
    await show(day());
    assert.equal(link(), null, "nothing to point at, no row");
  });

  it("leads with how you did, then the card of the day, then every pair", async () => {
    await showResults(results([{ ...pair(1), votes: three, mine: "a" }, { ...pair(2), votes: { a: 1, b: 4 }, mine: "a" }, { ...pair(3), votes: { a: 1, b: 0 } }]));
    assert.equal(host.querySelector("h1")?.textContent, "You called 1 of 2");
    const top = host.querySelector('[aria-label^="Card of the day"]');
    assert.match(top?.getAttribute("aria-label") ?? "", /Player 1.*8 of 11 picks/);
    assert.equal(top?.getAttribute("href"), "/u/p/cards/c1");
    assert.match(host.textContent!, /Player 1 wonYou called it/);
    assert.match(host.textContent!, /Player 4 wonYou went the other way/);
    assert.match(host.textContent!, /Too few picks to call/);
    assert.ok([...host.querySelectorAll("a")].some((link) => link.textContent === "Play today's five" && link.getAttribute("href") === "/face-off"));
    assert.ok(button("Share"));
  });

  it("your own winner is the headline", async () => {
    await showResults(results([{ ...pair(1), votes: three, owned: "a" }]));
    assert.equal(host.querySelector("h1")?.textContent, "Your Player 1 won");
    assert.match(host.textContent!, /Card of the day, and it's yours/);
    assert.ok(host.querySelector('[aria-label^="Card of the day, and it'))
  });

  it("a day with nothing to call offers no picture, and an empty day still leads back to the game", async () => {
    await showResults(results([{ ...pair(1), votes: { a: 1, b: 0 } }]));
    assert.doesNotMatch(host.textContent!, /Share|Card of the day/);
    await act(async () => root!.unmount());
    host.remove();
    await showResults(results([]));
    assert.match(host.textContent!, /Nobody's cards were up that day/);
    assert.match(host.textContent!, /Play today's five/);
  });

  it("the picture that can't be made says so and can be tried again", async () => {
    globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch;
    await showResults(results([{ ...pair(1), votes: three }]));
    await tap("Share");
    assert.ok(button("Try again"));
  });
});
