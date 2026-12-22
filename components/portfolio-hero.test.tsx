import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { PortfolioHero, type PortfolioHeroProps } from "@/components/portfolio-hero";
import type { ChartShare } from "@/components/collection-actions";
import { addDays } from "@/lib/chart/range";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import type { SinceVisit } from "@/lib/collection/since-visit";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

expose("window", win);
expose("self", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("MouseEvent", win.MouseEvent);
expose("localStorage", win.localStorage);
expose("IS_REACT_ACT_ENVIRONMENT", true);

after(() => win.close());

const today = snapshotDateInNewYork();
const noDays = { rows: [], loading: false, failed: false };
/** Where the movers section starts in the markup. */
const MOVERS = 'aria-labelledby="top-movers-title"';

/** 40 saved days from $41 up to $260; the live value is $285. */
const rows = Array.from({ length: 40 }, (_, index) => ({
  snapshot_date: addDays(today, index - 40),
  value: index < 15 ? 41 : 260,
}));

const base: PortfolioHeroProps = {
  cardCount: 3,
  collectionValue: 285,
  profitTotal: 250,
  pricedCount: 2,
  pricedInvested: 1000,
  investedAmount: 1100,
  paidCount: 2,
  withoutValueCount: 1,
  valuesLoading: false,
  valuesFailed: false,
  valuesMessage: null,
  onRetry: () => {},
  snapshots: { rows, loading: false },
};

function html(props: Partial<PortfolioHeroProps> = {}) {
  return renderToStaticMarkup(createElement(PortfolioHero, { ...base, ...props }));
}

function text(markup: string) {
  return markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

/** What a sighted collector reads: the markup's words without anything in an sr-only span. */
function seen(markup: string) {
  return text(markup.replace(/<span class="sr-only">[^<]*<\/span>/g, " "));
}

/** The hero's share slot, as the dashboard fills it: a chart share only when the chart can be shared. */
const chartButton = (chart: ChartShare | null) =>
  chart ? createElement("button", { type: "button", "aria-label": "Share your collection chart", onClick: chart.share }) : null;

describe("PortfolioHero hero", () => {
  it("shows a friendly thin state with fewer than two days, not a flat line", () => {
    const out = html({ snapshots: { rows: [], loading: false } });
    assert.match(text(out), /Your chart starts today/);
    assert.doesNotMatch(out, /data-gain/);
    assert.doesNotMatch(out, /Chart range/);
  });

  it("shows the starts-today state, not a flat line then a jump, with one saved day plus today", () => {
    win.localStorage.clear();
    const out = html({ snapshots: { rows: [{ snapshot_date: addDays(today, -1), value: 41 }], loading: false } });
    assert.match(text(out), /Your chart starts today/);
    assert.doesNotMatch(out, /data-gain/);
    assert.doesNotMatch(out, /Chart range/);
    assert.doesNotMatch(out, /Share your collection chart/);
  });

  it("keeps the change line one fixed-height row, with no card-added text in the header", () => {
    win.localStorage.clear();
    const out = html({
      cards: [{ ...fixtureCard("a", "Jordan Love", 100), createdAt: `${addDays(today, -3)}T15:00:00Z` }],
      values: new Map([["a", okValue(285)]]),
      cardHistory: new Map(),
    });
    const row = out.slice(out.indexOf('data-slot="hero-change"') - 120, out.indexOf('data-slot="hero-change"'));
    assert.match(row, /class="[^"]*\bh-6\b[^"]*overflow-hidden/);
    assert.doesNotMatch(row, /flex-wrap|min-h-6/);
    const header = out.slice(0, out.indexOf('role="img"'));
    assert.doesNotMatch(header, /violet-700[^>]*>\+ /);
  });

  it("never shows $0 while values load", () => {
    const out = html({ collectionValue: 0, valuesLoading: true });
    assert.doesNotMatch(out, /\$0\.00/);
    assert.match(out, /animate-pulse|shimmer/);
    assert.doesNotMatch(out, /data-gain/);
  });

  it("keeps Retry when values fail", () => {
    const out = html({ valuesFailed: true, valuesMessage: "Couldn't load values." });
    assert.match(out, /Couldn&#x27;t load values\./);
    assert.match(out, />Retry</);
  });

  it("shows a failed load on the fixed change line, so the chart and cards under it never move", () => {
    const failed = html({ valuesFailed: true, valuesMessage: "Couldn't load values." });
    const line = failed.slice(failed.indexOf('data-slot="hero-change"') - 120, failed.indexOf('class="hero-chart'));
    // The message and Retry are in the fixed-height row, not in a row of their own under it.
    assert.match(line, /class="[^"]*\bh-6\b/);
    assert.match(line, /Couldn&#x27;t load values\./);
    assert.match(line, />Retry</);
    assert.equal(failed.split("Couldn&#x27;t load values.").length - 1, 1);
    // A long message cuts off with "…" and Retry stays whole and tappable.
    assert.match(line, /class="[^"]*\btruncate\b[^"]*">Couldn/);
    assert.match(line, /<button[^>]*class="[^"]*hit-44[^"]*shrink-0/);
    assert.doesNotMatch(line.slice(0, 140), /overflow-hidden/);
  });

  it("only hands the chart share to its top-row controls for a collection that is not private", () => {
    assert.match(html({ shareable: true, actions: chartButton }), /aria-label="Share your collection chart"/);
    assert.doesNotMatch(html({ shareable: false, actions: chartButton }), /Share your collection chart/);
    // No share control of its own: the dashboard's one share button fills the slot.
    assert.doesNotMatch(html({ shareable: true }), /Share your collection chart/);
  });

  it("is one open block on the page, not a bordered card, titled Collection", () => {
    const out = html();
    const section = out.match(/<section class="([^"]*)" aria-label="Collection value"/)?.[1] ?? "";
    assert.match(section, /collection-hero/);
    assert.doesNotMatch(section, /\bborder\b|rounded-3xl|bg-white/);
    assert.match(out, /<h1[^>]*>Collection<\/h1>/);
  });

  it("lets the layout explain: no caption beside the pill, the toggle or the top card", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", null)];
    const out = html({ ...market, cards: [...marketCards, ...cards] });
    const words = seen(out);
    for (const gone of ["market move", "Price moves only", "Total value", "Card added", "Your most valuable", "All have a value"]) {
      assert.equal(words.includes(gone), false, gone);
    }
    // Screen readers still hear what the pill measures.
    assert.match(text(out), /\+\$29\.00 \(\+20\.3%\) market move/);
    assert.doesNotMatch(out, /data-slot="mode-hint"/);
  });
});

describe("PortfolioHero stat grid", () => {
  it("is one slim strip of chips: the count, then the without-a-value shortcut, nothing repeated from the hero", () => {
    win.localStorage.clear();
    const out = html();
    const strip = out.slice(out.lastIndexOf("<div", out.indexOf('data-slot="collection-stats"')));
    const words = text(strip);
    assert.match(words, /3 cards/);
    assert.doesNotMatch(words, /Invested|Profit/);
    assert.match(words, /1 without a value yet/);
    assert.doesNotMatch(words, /\$285\.00/);
    // One row that scrolls sideways, never a grid of boxes.
    const classes = strip.match(/^<div[^>]*class="([^"]*)"/)?.[1] ?? "";
    assert.match(classes, /\bflex\b/);
    assert.match(classes, /overflow-x-auto/);
    assert.doesNotMatch(strip, /grid-cols-2|min-h-\[124px\]/);
  });

  it("makes the without-a-value hint a button that opens those cards", async () => {
    let opened = 0;
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(PortfolioHero, { ...base, onShowWithoutValue: () => (opened += 1) }));
    });
    const hint = [...host.querySelectorAll("button")].find((node) => node.textContent === "1 without a value yet");
    assert.ok(hint);
    await act(async () => {
      hint.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(opened, 1);
    await act(async () => {
      root.unmount();
    });
  });

  it("never shows invested or profit, even with a loss", () => {
    const words = text(html({ profitTotal: -100 }));
    assert.doesNotMatch(words, /−\$100\.00/);
    assert.doesNotMatch(words, /Profit/);
    assert.doesNotMatch(words, /Invested/);
  });

  it("never asks for a price paid when no card has one", () => {
    const out = html({ pricedCount: 0, paidCount: 0 });
    const words = text(out);
    // No card with a value: no Top card chip at all, not a box that explains why it is empty.
    assert.doesNotMatch(out, /data-stat-tile="(Top|Best) card"/);
    assert.doesNotMatch(words, /Shows once a card has a value/);
    assert.doesNotMatch(words, /price paid|what you paid/i);
  });
});

function fixtureCard(id: string, playerName: string, paid: number | null): SportsCard {
  return {
    id,
    playerName,
    year: 2023,
    yearLabel: "2023",
    setBrand: "Prizm",
    setIsCustom: false,
    cardNumber: "1",
    noNumber: false,
    grade: "PSA 10",
    parallel: "Base",
    parallelIsCustom: false,
    serialRun: null,
    serialNo: null,
    isRookie: false,
    isAuto: false,
    isRelic: false,
    conditionType: "graded",
    gradeQualifier: "",
    certNumber: "",
    sport: "Football",
    purchasePrice: paid,
    purchaseDate: "",
    estimatedSellPrice: 0,
    sellPrice: null,
    sellDate: null,
    notes: "",
    photoDataUrl: null,
    accent: "#7C3AED",
    createdAt: "2026-10-01T12:00:00Z",
    updatedAt: "2026-10-01T12:00:00Z",
  };
}

function okValue(median: number): CardValueResult {
  return { status: "ok", median, low: median, high: median, nSales: 9, matchedAt: null };
}

describe("PortfolioHero top movers and best card", () => {
  it("lists three movers with a sparkline and % each, and the best card with its gain", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Cam Ward", 100), fixtureCard("c", "Jaxson Dart", 30), fixtureCard("d", "Travis Hunter", 50)];
    const values = new Map([
      ["a", okValue(120)],
      ["b", okValue(80)],
      ["c", okValue(33)],
      ["d", okValue(55)],
    ]);
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -20), value: 60 }, { date: today, value: 120 }]],
      ["b", [{ date: addDays(today, -20), value: 100 }, { date: today, value: 80 }]],
      ["c", [{ date: addDays(today, -20), value: 32 }, { date: today, value: 33 }]],
      ["d", [{ date: addDays(today, -20), value: 50 }, { date: today, value: 55 }]],
    ]);
    const out = html({ cards, values, cardHistory });
    const movers = out.slice(out.indexOf(MOVERS));
    const words = text(movers);
    assert.match(words, /Jordan Love.*\+100%.*Cam Ward.*−20\.0%.*Travis Hunter.*\+10\.0%/);
    assert.doesNotMatch(words, /Jaxson Dart/);
    assert.equal((movers.match(/role="img"/g) ?? []).length, 3);
    const best = text(out.slice(out.indexOf("Best card")));
    assert.match(best, /Jordan Love ▲ up \+\$80\.00/);
  });

  it("shows a mover with no change as a gray 0.0%, not green", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Drake Maye", null)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -20), value: 120 }, { date: today, value: 120 }]],
      ["b", [{ date: addDays(today, -20), value: 100 }, { date: today, value: 110 }]],
    ]);
    const out = html({ cards, values: new Map([["a", okValue(120)], ["b", okValue(110)]]), cardHistory });
    const movers = out.slice(out.indexOf(MOVERS));
    assert.match(movers, /data-gain="flat"[^>]*class="[^"]*zinc[^"]*"[^>]*>0\.0%</);
    assert.match(movers, /aria-label="Jordan Love, unchanged this week"/);
  });
});

describe("PortfolioHero since the last visit", () => {
  const cards = [fixtureCard("a", "Jordan Love", null), fixtureCard("b", "Drake Maye", null), fixtureCard("c", "Bo Nix", null)];
  const values = new Map([["a", okValue(48)], ["b", okValue(20)], ["c", okValue(9.5)]]);
  const since: SinceVisit = {
    since: "Saturday",
    held: ["b"],
    moves: [
      { cardId: "a", from: 44, to: 48, delta: 4, pct: 9.09 },
      { cardId: "c", from: 10, to: 9.5, delta: -0.5, pct: -5 },
    ],
  };
  const cardHistory = new Map([["a", [{ date: addDays(today, -20), value: 44 }, { date: today, value: 48 }]]]);

  it("opens on it: the total, then each card's dollars and the price it moved from and to", () => {
    const out = html({ cards, values, cardHistory, since });
    const block = out.slice(out.indexOf(MOVERS));
    assert.match(out, /data-movers="visit"/);
    assert.match(text(block), /Since Saturday ▲ up \+\$3\.50/);
    assert.match(text(block), /Jordan Love ▲ up \+\$4\.00 \$44 → \$48/);
    assert.match(text(block), /Bo Nix ▼ down −\$0\.50 \$10\.00 → \$9\.50/);
    assert.match(text(block), /Visit : since your last visit/);
    assert.doesNotMatch(block, /emerald|rose-|red-|green-/, "a drop is gray, never an alarm");
  });

  it("a lane shows only its own cards, with their own total, and nothing when none of them moved or were checked", () => {
    const lane = html({ cards: [cards[2]], values, since });
    assert.match(text(lane), /Since Saturday ▼ down −\$0\.50/);
    assert.doesNotMatch(lane, /Jordan Love/);
    assert.doesNotMatch(text(html({ cards: [cards[1]], values, since: { ...since, held: [] } })), /Saturday/);
  });

  it("says how many more moved when the total covers cards it doesn't show", () => {
    const five = ["a", "b", "c", "d", "e"].map((id) => fixtureCard(id, `Player ${id}`, null));
    const moves = five.map((card, i) => ({ cardId: card.id, from: 10, to: 20 - i, delta: 10 - i, pct: 10 }));
    assert.match(text(html({ cards: five, values, since: { since: "Saturday", held: [], moves } })), /and 2 more/);
    assert.doesNotMatch(text(html({ cards, values, since })), /and \d+ more/);
  });

  it("says no change only about prices that were checked again, and never lists a week of 0.0% as movers", () => {
    const flat = new Map([["a", [{ date: addDays(today, -20), value: 48 }, { date: today, value: 48 }]]]);
    const out = html({ cards, values, cardHistory: flat, since: { since: "yesterday", held: ["a", "b"], moves: [] } });
    assert.match(text(out), /2 prices checked since yesterday, no change/);
    assert.doesNotMatch(text(out), /Biggest movers this week/);
  });

  it("is silent on a first visit", () => {
    assert.doesNotMatch(text(html({ cards, values, since: null })), /Since |no change/);
  });
});

describe("PortfolioHero with no prices at all", () => {
  const none: CardValueResult = { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: "2026-12-20T00:00:00Z" };
  const bare = { collectionValue: 0, pricedCount: 0, cardCount: 2, withoutValueCount: 2, values: new Map([["a", none], ["b", none]]) };

  it("says No price yet and why, never $0.00, with no chart controls", () => {
    const out = html({ ...bare, cards: [fixtureCard("a", "Jordan Love", null), fixtureCard("b", "Drake Maye", null)] });
    assert.match(text(out), /No price yet/);
    assert.match(text(out), /No recent sales of these 2 cards/);
    assert.match(text(out), /Waiting on a sale/);
    assert.doesNotMatch(text(out), /\$0/);
    assert.doesNotMatch(out, /data-slot="mode-toggle"|data-slot="range-track"/);
  });

  it("keeps a real total when even one card has a price, and a sold-only collection as it was", () => {
    const cards = [fixtureCard("a", "Jordan Love", null)];
    assert.match(text(html({ cards, collectionValue: 12, pricedCount: 1 })), /\$12\.00/);
    const sold = [{ ...cards[0], sellPrice: 30, sellDate: "2026-11-01" }];
    assert.doesNotMatch(text(html({ ...bare, cards: sold })), /No price yet/);
  });
});

describe("PortfolioHero cost basis is optional", () => {
  it("opens on Biggest movers this week, from market prices, for cards with no paid value", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", null), fixtureCard("b", "Cam Ward", null)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -6), value: 100 }, { date: today, value: 125 }]],
      ["b", [{ date: addDays(today, -3), value: 50 }, { date: today, value: 45 }]],
    ]);
    const out = html({ cards, values: new Map([["a", okValue(125)], ["b", okValue(45)]]), cardHistory });
    const movers = out.slice(out.indexOf(MOVERS));
    const words = text(movers);
    assert.match(words, /Biggest movers this week/);
    assert.match(words, /Jordan Love.*\+25\.0%.*Cam Ward.*−10\.0%/);
    // No paid value anywhere: no Since you paid, no Paid line, never $0.
    assert.doesNotMatch(words, /since you paid|Paid|\$0/i);
    assert.doesNotMatch(movers, /aria-pressed/);
  });

  it("offers Since you paid only when a card has a paid value, and lists only those cards", async () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Cam Ward", null), fixtureCard("c", "Jaxson Dart", 0)];
    const values = new Map([["a", okValue(60)], ["b", okValue(300)], ["c", okValue(20)]]);
    const cardHistory = new Map([
      ["b", [{ date: addDays(today, -6), value: 250 }, { date: today, value: 300 }]],
    ]);
    const hero = await mountHero({ cards, values, cardHistory, cardDays: noDays });
    const section = () => hero.host.querySelector("section[aria-labelledby='top-movers-title']")!;
    const buttons = [...section().querySelectorAll("button[aria-pressed]")];
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].getAttribute("aria-pressed"), "true");
    assert.match(text(section().outerHTML), /Cam Ward/);
    await act(async () => (buttons[1] as HTMLElement).click());
    const words = text(section().outerHTML);
    assert.match(words, /Jordan Love ▲ up \+50\.0% Paid \$40/);
    assert.doesNotMatch(words, /Cam Ward|Jaxson Dart|\$0/);
    await hero.unmount();

    // No card moved this week: it opens on Since you paid, with no toggle to an empty Week.
    const paidOnly = await mountHero({ cards, values, cardHistory: new Map(), cardDays: noDays });
    const only = paidOnly.host.querySelector("section[aria-labelledby='top-movers-title']")!;
    assert.equal(only.getAttribute("data-movers"), "paid");
    assert.equal(only.querySelectorAll("button[aria-pressed]").length, 0);
    assert.match(text(only.outerHTML), /Since you paid (JL )?Jordan Love ▲ up \+50\.0% Paid \$40/);
    await paidOnly.unmount();
  });

  it("draws no movers section at all with no moves, and never asks for what you paid", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", null)];
    const out = html({ cards, values: new Map([["a", okValue(60)]]), cardHistory: new Map() });
    assert.equal(out.indexOf(MOVERS), -1);
    assert.doesNotMatch(out, /data-movers|data-slot="movers-empty"/);
    assert.doesNotMatch(text(out), /No price moves this week yet|Biggest movers|Moves show here/);
    assert.doesNotMatch(text(out), /what you paid|price paid|Paid \$/i);
  });

  it("is one swipe row of small cards, each a link to its card, with no caption under the heading", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", null), fixtureCard("b", "Cam Ward", null)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -6), value: 100 }, { date: today, value: 125 }]],
      ["b", [{ date: addDays(today, -3), value: 50 }, { date: today, value: 45 }]],
    ]);
    const out = html({ cards, values: new Map([["a", okValue(125)], ["b", okValue(45)]]), cardHistory });
    const movers = out.slice(out.indexOf(MOVERS));
    const row = movers.match(/<ul[^>]*class="([^"]*)"/)?.[1] ?? "";
    assert.match(row, /overflow-x-auto/);
    assert.match(row, /\bflex\b/);
    assert.match(movers, /<ul[^>]*data-no-pull/);
    assert.match(movers, /href="\/cards\/a"[\s\S]*href="\/cards\/b"/);
    assert.doesNotMatch(text(movers), /Market price change, past 7 days|Change vs what you paid/);
  });

  it("reads Top card, never Best card or a gain, when no card has a paid value", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", null)];
    const out = html({ cards, values: new Map([["a", okValue(60)]]), cardHistory: new Map() });
    const strip = out.slice(out.indexOf('data-slot="collection-stats"'));
    const stats = text(strip);
    assert.match(stats, /Top card (JL )?Jordan Love \$60\.00/);
    assert.doesNotMatch(stats, /Your most valuable|Best card|Since you paid|\+\$/i);
    // The chip is the way to the card.
    assert.match(strip, /<a[^>]*data-stat-tile="Top card"[^>]*href="\/cards\/a"|<a[^>]*href="\/cards\/a"[^>]*data-stat-tile="Top card"/);
  });

  it("uses the chart's purple style: ▲ purple tint or ▼ gray, never green or red", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Cam Ward", 100)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -5), value: 60 }, { date: today, value: 120 }]],
      ["b", [{ date: addDays(today, -5), value: 100 }, { date: today, value: 80 }]],
    ]);
    const out = html({ cards, values: new Map([["a", okValue(120)], ["b", okValue(80)]]), cardHistory });
    const lower = out.slice(out.indexOf('data-slot="collection-stats"'));
    assert.doesNotMatch(lower, /emerald|rose|green|red-/);
    assert.match(lower, /data-gain="up"[^>]*class="[^"]*violet[^"]*"/);
    assert.match(lower, /data-gain="down"[^>]*class="[^"]*zinc[^"]*"/);
    assert.match(text(lower), /▲ up \+100%/);
    assert.match(text(lower), /▼ down −20\.0%/);
    // Sparks are brand purple whatever the direction.
    assert.doesNotMatch(lower.slice(lower.indexOf(MOVERS)), /text-(emerald|rose)/);
  });
});

/** Fires once on observe with a 340px box, like the hero on a phone. */
class HeroResizeObserver {
  constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.callback([{ contentRect: { width: 340 } }]);
  }
  disconnect() {}
}

async function mountHero(props: Partial<PortfolioHeroProps> = {}) {
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(PortfolioHero, { ...base, ...props }));
  });
  return {
    host,
    rerender: (next: Partial<PortfolioHeroProps>) =>
      act(async () => {
        root.render(createElement(PortfolioHero, { ...base, ...next }));
      }),
    unmount: () =>
      act(async () => {
        root.unmount();
        host.remove();
      }),
  };
}

async function settle(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("PortfolioHero redesign: line, ATH and chips", () => {
  before(() => expose("ResizeObserver", HeroResizeObserver));
  after(() => expose("ResizeObserver", undefined));

  it("draws a smooth line, never steps", () => {
    const source = readFileSync(join(process.cwd(), "components/portfolio-hero.tsx"), "utf8");
    assert.match(source, /curve="monotone"/);
    assert.doesNotMatch(source, /curve="step"/);
  });

  it("shows the ATH only when it is 1%+ above the latest value, and never while scrubbing", async () => {
    win.localStorage.clear();
    win.localStorage.setItem("slabhold:chart-mode:collection", "value");
    const peak = rows.map((row, index) => ({ ...row, value: index === 30 ? 300 : 280 }));
    const hero = await mountHero({ snapshots: { rows: peak, loading: false }, collectionValue: 285 });
    assert.match(hero.host.textContent ?? "", /ATH \$300/);
    const svg = hero.host.querySelector("svg[role='img']");
    assert.ok(svg);
    const press = new win.MouseEvent("pointerdown", { bubbles: true, clientX: 100 });
    Object.defineProperty(press, "pointerType", { value: "touch" });
    Object.defineProperty(press, "pointerId", { value: 1 });
    svg.dispatchEvent(press);
    await settle(60);
    assert.doesNotMatch(hero.host.textContent ?? "", /ATH/);
    await hero.unmount();

    const rising = await mountHero({});
    assert.doesNotMatch(rising.host.textContent ?? "", /ATH/, "the latest point is the high");
    await rising.unmount();
    win.localStorage.clear();
  });

  it("puts the range chips in one track under the chart, the active one with a dot in the line's tone", async () => {
    win.localStorage.clear();
    const hero = await mountHero(market);
    const track = hero.host.querySelector('[data-slot="range-track"]');
    assert.ok(track);
    assert.equal(track.getAttribute("role"), "group");
    const controls = track.closest('[data-slot="hero-controls"]');
    assert.ok(controls);
    assert.ok(controls.previousElementSibling?.querySelector("svg[role='img']"), "right after the chart");
    // A quiet control: no filled track, and the unit toggle shares its row.
    assert.doesNotMatch(track.getAttribute("class") ?? "", /\bbg-/);
    assert.ok(controls.querySelector('[data-slot="mode-toggle"]'));
    const active = track.querySelector("[aria-pressed='true']");
    const dot = active?.querySelector("[data-range-dot]");
    assert.ok(dot);
    assert.match(dot.getAttribute("class") ?? "", /violet/);
    assert.equal(track.querySelectorAll("[data-range-dot]").length, 1);
    await hero.unmount();
  });
});

describe("PortfolioHero redesign: the count-up", () => {
  before(() => expose("ResizeObserver", HeroResizeObserver));
  after(() => expose("ResizeObserver", undefined));

  const headline = (host: HTMLElement) => host.querySelector('[data-slot="hero-value"]');

  it("does not count when the value is there at mount", async () => {
    win.localStorage.clear();
    const hero = await mountHero({});
    assert.equal(headline(hero.host)?.textContent, "$285.00");
    await hero.unmount();
  });

  it("counts once from the last saved day's total, never $0 or the range's start, when values land, then hands aria-live back", async () => {
    win.localStorage.clear();
    const hero = await mountHero({ valuesLoading: true, collectionValue: 0 });
    await settle(50); // the count-up's own chunk, fetched on mount, lands before the values do
    await hero.rerender({ valuesLoading: false });
    const node = headline(hero.host);
    assert.ok(node);
    // Yesterday's total was $260 (30D starts at $41): it counts from $260 up to $285.
    assert.equal(node.textContent, "$260.00");
    assert.equal(node.getAttribute("aria-live"), "off");
    await settle(120);
    assert.notEqual(node.textContent, "$0.00");
    await settle(400);
    assert.equal(node.textContent, "$285.00");
    assert.equal(node.getAttribute("aria-live"), "polite");
    assert.equal((hero.host.textContent ?? "").split("$285.00").length - 1, 1, "one value, no screen-reader copy");
    await hero.unmount();
  });

  it("after adding a card, counts from the total it just showed: a $2.25 card is +$2.25, not the whole range", async () => {
    win.localStorage.clear();
    const hero = await mountHero({ valuesLoading: true, collectionValue: 0 });
    await settle(50);
    await hero.rerender({ valuesLoading: false });
    await settle(600);
    const node = headline(hero.host);
    assert.equal(node?.textContent, "$285.00");
    // The new card's value loads, then lands.
    await hero.rerender({ valuesLoading: true, cardCount: 4 });
    await hero.rerender({ valuesLoading: false, cardCount: 4, collectionValue: 287.25 });
    assert.equal(headline(hero.host)?.textContent, "$285.00", "from the total already on screen");
    await settle(600);
    assert.equal(headline(hero.host)?.textContent, "$287.25");
    await hero.unmount();
  });

  it("no saved day and nothing shown yet: the total simply shows, no count from a made-up start", async () => {
    win.localStorage.clear();
    const hero = await mountHero({ valuesLoading: true, collectionValue: 0, snapshots: noDays });
    await settle(50);
    await hero.rerender({ valuesLoading: false, snapshots: noDays });
    assert.equal(headline(hero.host)?.textContent, "$285.00");
    await hero.unmount();
  });

  it("does not count with reduced motion", async () => {
    win.localStorage.clear();
    Object.defineProperty(win, "matchMedia", {
      configurable: true,
      value: (query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} }),
    });
    try {
      const hero = await mountHero({ valuesLoading: true });
      await settle(50);
      await hero.rerender({ valuesLoading: false });
      assert.equal(headline(hero.host)?.textContent, "$285.00");
      await hero.unmount();
    } finally {
      delete (win as { matchMedia?: unknown }).matchMedia;
    }
  });
});

describe("PortfolioHero redesign: stat cards and movers", () => {
  it("is exactly two named chips, Cards then Best card, each with an aria-hidden icon", () => {
    win.localStorage.clear();
    const out = html({
      cards: [fixtureCard("a", "Jordan Love", 100)],
      values: new Map([["a", okValue(130)]]),
      cardHistory: new Map(),
    });
    const tiles = [...out.matchAll(/data-stat-tile="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(tiles, ["Cards", "Best card"]);
    for (const name of tiles) {
      const tile = out.slice(out.indexOf(`data-stat-tile="${name}"`));
      assert.match(tile.slice(0, 600), /<svg[^>]*aria-hidden="true"/);
    }
  });

  it("never shows invested or profit, whatever the props say", () => {
    const words = text(html({ profitTotal: 250, investedAmount: 1100, pricedInvested: 1000, paidCount: 2, pricedCount: 2 }));
    for (const gone of ["Invested", "Profit", "$1,100.00", "+$250.00", "on 2 cards"]) {
      assert.equal(words.includes(gone), false, gone);
    }
  });

  it("reads Top card, the most valuable card and no red, when every priced card is down", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 100), fixtureCard("b", "Cam Ward", 300), fixtureCard("c", "Jaxson Dart", 50)];
    const values = new Map([
      ["a", okValue(80)],
      ["b", okValue(210)],
      ["c", okValue(40)],
    ]);
    const out = html({ cards, values, cardHistory: new Map() });
    const stats = out.slice(out.lastIndexOf("<div", out.indexOf('data-slot="collection-stats"')), out.indexOf(MOVERS));
    assert.match(text(stats), /Top card (CW )?Cam Ward \$210\.00/);
    assert.doesNotMatch(text(stats), /Your most valuable/);
    assert.doesNotMatch(stats, /Best card/);
    assert.doesNotMatch(stats, /rose/);
  });

  it("reads Best card with its gain when one card is up", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 100), fixtureCard("b", "Cam Ward", 300)];
    const values = new Map([
      ["a", okValue(130)],
      ["b", okValue(210)],
    ]);
    const out = html({ cards, values, cardHistory: new Map() });
    const stats = text(out.slice(out.indexOf('data-slot="collection-stats"'), out.indexOf(MOVERS)));
    // "since you paid" is read out, not printed: the ▲ and the dollars already say gain.
    assert.match(stats, /Best card (JL )?Jordan Love ▲ up \+\$30\.00 since you paid/);
    assert.doesNotMatch(seen(out.slice(out.indexOf('data-slot="collection-stats"'), out.indexOf(MOVERS))), /since you paid/i);
    assert.doesNotMatch(stats, /Top card/);
  });

  it("gives up and down movers an arrow and flat none, reserves 64x24 for each spark", () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Cam Ward", 100), fixtureCard("c", "Jaxson Dart", 30)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -20), value: 60 }, { date: today, value: 120 }]],
      ["b", [{ date: addDays(today, -20), value: 100 }, { date: today, value: 80 }]],
      ["c", [{ date: addDays(today, -20), value: 33 }, { date: today, value: 33 }]],
    ]);
    const out = html({ cards, values: new Map([["a", okValue(120)], ["b", okValue(80)], ["c", okValue(33)]]), cardHistory });
    const movers = out.slice(out.indexOf(MOVERS));
    assert.match(movers, /data-gain="up"[^>]*><span aria-hidden="true"[^>]*>▲</);
    assert.match(movers, /data-gain="down"[^>]*><span aria-hidden="true"[^>]*>▼</);
    assert.match(movers, /data-gain="flat"[^>]*>0\.0%</);
    assert.equal((movers.match(/data-spark-slot="" class="[^"]*\bh-6 w-16\b/g) ?? []).length, 3);
    assert.equal((movers.match(/data-spark-end/g) ?? []).length, 3);
  });

  it("shows Paid $X under the name, with no spark slot, once Since you paid is picked", async () => {
    win.localStorage.clear();
    const cards = [fixtureCard("a", "Jordan Love", 40), fixtureCard("b", "Cam Ward", 100)];
    const cardHistory = new Map([
      ["a", [{ date: addDays(today, -6), value: 50 }, { date: today, value: 60 }]],
    ]);
    const hero = await mountHero({ cards, values: new Map([["a", okValue(60)], ["b", okValue(80)]]), cardHistory, cardDays: noDays });
    const section = () => hero.host.querySelector("section[aria-labelledby='top-movers-title']")!;
    assert.equal(section().getAttribute("data-movers"), "week");
    const paidButton = [...section().querySelectorAll("button")].find((b) => /since you paid/.test(b.textContent ?? ""))!;
    await act(async () => paidButton.click());
    const movers = section().outerHTML;
    assert.match(text(movers), /Since you paid/);
    assert.doesNotMatch(text(movers), /Change vs what you paid/);
    assert.doesNotMatch(movers, /role="img"/);
    assert.match(text(movers), /Paid \$40/);
    assert.match(text(movers), /Paid \$100/);
    // Beside the change, at every width, with no empty spark slot taking the name's room.
    assert.doesNotMatch(movers, /data-spark-slot/);
    assert.match(text(movers), /Jordan Love ▲ up \+50\.0% Paid \$40/);
    assert.doesNotMatch(movers, /max-\[359px\]:hidden[^"]*"[^>]*>Paid/);
    await hero.unmount();
  });
});

/**
 * The market-move fixture: Jordan Love ($41) is held all along; Cam Ward
 * ($215) is added 25 days ago. Prices: Love $41 → $45 on that day, then
 * Love $50 and Ward $235 live today ($285). The saved totals jump $41 → $260
 * on the add, which the old header read as "+$244.00 (+595%)".
 */
const addIndex = 15;
const addDate = rows[addIndex].snapshot_date;
const marketCards = [
  { ...fixtureCard("a", "Jordan Love", 40), createdAt: `${rows[0].snapshot_date}T15:00:00Z` },
  { ...fixtureCard("b", "Cam Ward", 200), createdAt: `${addDate}T15:00:00Z` },
];
const marketDays = rows.flatMap((row, index) => [
  { cardId: "a", date: row.snapshot_date, value: index < addIndex ? 41 : 45, held: true },
  ...(index >= addIndex ? [{ cardId: "b", date: row.snapshot_date, value: 215, held: true }] : []),
]);
const market: Partial<PortfolioHeroProps> = {
  cards: marketCards,
  values: new Map([
    ["a", okValue(50)],
    ["b", okValue(235)],
  ]),
  cardHistory: new Map(),
  cardDays: { rows: marketDays, loading: false, failed: false },
};

/** The value card alone, without Best card and Top movers below it. */
function heroOnly(props: Partial<PortfolioHeroProps>) {
  const out = html(props);
  return out.slice(0, out.indexOf("</section>"));
}

describe("PortfolioHero market move (Performance)", () => {
  it("leads with the value and the market move for the range, never counting the add as a gain", () => {
    win.localStorage.clear();
    const out = html(market);
    const words = text(out);
    assert.equal((words.match(/\$285\.00/g) ?? []).length, 1);
    // 1M: Love +$4 on $41, then +$25 on $260 = +$29.00, (45/41 × 285/260 − 1) = +20.3%.
    assert.match(words, /\+\$29\.00 \(\+20\.3%\) market move/);
    assert.doesNotMatch(words, /595%|\+\$244/);
    assert.match(out, /data-gain="up"[^>]*class="[^"]*violet/);
    assert.match(words, /▲ up \+\$29\.00/);
  });

  it("does not move when a card is added and prices stand still", () => {
    win.localStorage.clear();
    const still = rows.flatMap((row, index) => [
      { cardId: "a", date: row.snapshot_date, value: 50, held: true },
      ...(index >= addIndex ? [{ cardId: "b", date: row.snapshot_date, value: 235, held: true }] : []),
    ]);
    // The value card alone: Best card below carries its own ▲.
    const out = heroOnly({ ...market, cardDays: { rows: still, loading: false, failed: false } });
    assert.match(out, /data-gain="flat"[^>]*class="[^"]*zinc/);
    assert.match(text(out), /\$0\.00 \(0\.0%\) market move/);
    assert.doesNotMatch(text(out), /[▲▼]/);
    assert.doesNotMatch(text(out), /\+0\.0%/);
  });

  it("marks a fall with ▼ and a minus in muted gray, never color alone", () => {
    win.localStorage.setItem("slabhold:chart-range:collection", "7d");
    const out = heroOnly({
      ...market,
      values: new Map([
        ["a", okValue(36)],
        ["b", okValue(215)],
      ]),
      collectionValue: 251,
    });
    assert.match(out, /data-gain="down"[^>]*class="[^"]*zinc/);
    assert.doesNotMatch(out, /data-gain="up"/);
    assert.match(text(out), /▼ down −\$9\.00 \(−3\.5%\) market move/);
    assert.doesNotMatch(out, /rose|emerald|teal/);
    win.localStorage.clear();
  });

  it("is purple ▲ at +0.6%, gray ▼ at −0.6%, and gray with no arrow only when it reads 0.0%", () => {
    win.localStorage.setItem("slabhold:chart-range:collection", "7d");
    const gain = (love: number) =>
      html({ ...market, values: new Map([["a", okValue(love)], ["b", okValue(215)]]) }).match(/data-gain="(\w+)"[^>]*class="([^"]*)"/);
    // 7D base: $45 + $215 = $260.
    assert.equal(gain(46.56)?.[1], "up");
    assert.match(gain(46.56)?.[2] ?? "", /violet/);
    assert.equal(gain(43.44)?.[1], "down");
    assert.doesNotMatch(gain(43.44)?.[2] ?? "", /rose|violet/);
    assert.equal(gain(45)?.[1], "flat");
    win.localStorage.clear();
  });

  it("uses the remembered range, measured from that range's own start", () => {
    win.localStorage.setItem("slabhold:chart-range:collection", "7d");
    assert.match(text(html(market)), /\+\$25\.00 \(\+9\.6%\) market move/);
    win.localStorage.clear();
  });

  it("offers 1W 1M 3M 1Y All only as far back as the history goes, as a labeled group", () => {
    win.localStorage.clear();
    const out = heroOnly(market);
    assert.match(out, /role="group" aria-label="Chart range"/);
    assert.match(out, /aria-pressed="true"[^>]*>1M</);
    assert.match(out, />1W</);
    assert.match(out, />All</);
    assert.doesNotMatch(out, />3M</);
    assert.doesNotMatch(out, />1Y</);
    assert.doesNotMatch(out, />30D</);
  });

  it("says Not enough history yet, with no %, when there is under a day of prices", () => {
    win.localStorage.clear();
    const out = heroOnly({ ...market, cardDays: { rows: [], loading: false, failed: false } });
    assert.match(text(out), /Not enough history yet/);
    assert.doesNotMatch(out, /data-gain/);
    assert.doesNotMatch(text(out), /%\)/);
  });

  it("says Not enough history yet instead of a % from a base under $1", () => {
    win.localStorage.clear();
    const penny = rows.map((row, index) => ({ cardId: "a", date: row.snapshot_date, value: index < 30 ? 0.01 : 0.5, held: true }));
    const out = heroOnly({
      ...market,
      cards: [marketCards[0]],
      values: new Map([["a", okValue(0.5)]]),
      collectionValue: 0.5,
      cardDays: { rows: penny, loading: false, failed: false },
    });
    assert.match(text(out), /Not enough history yet/);
    assert.doesNotMatch(out, /data-gain/);
  });

  it("shows a skeleton, never a %, while per-card prices load", () => {
    win.localStorage.clear();
    const out = heroOnly({ ...market, cardDays: { rows: [], loading: true, failed: false } });
    assert.doesNotMatch(out, /data-gain/);
    assert.doesNotMatch(text(out), /Not enough history/);
    assert.match(out, /animate-pulse|shimmer/);
  });
});

describe("PortfolioHero chart is always brand purple", () => {
  before(() => expose("ResizeObserver", HeroResizeObserver));
  after(() => expose("ResizeObserver", undefined));

  for (const [name, love] of [["up", 50], ["down", 36]] as const) {
    it(`draws the line, fill and today dot purple when the range is ${name}, in both modes`, async () => {
      for (const mode of ["performance", "value"]) {
        win.localStorage.setItem("slabhold:chart-mode:collection", mode);
        const hero = await mountHero({ ...market, values: new Map([["a", okValue(love)], ["b", okValue(235)]]) });
        const svg = hero.host.querySelector("svg[role='img']");
        assert.match(svg?.getAttribute("class") ?? "", /text-violet-600 dark:text-violet-400/);
        assert.doesNotMatch(svg?.getAttribute("class") ?? "", /emerald|rose|teal/);
        await hero.unmount();
      }
      win.localStorage.clear();
    });
  }
});

describe("PortfolioHero Performance | Value toggle, chips and scrub", () => {
  before(() => expose("ResizeObserver", HeroResizeObserver));
  after(() => expose("ResizeObserver", undefined));

  const headline = (host: HTMLElement) => host.querySelector('[data-slot="hero-value"]')?.textContent;
  const change = (host: HTMLElement) => host.querySelector('[data-slot="hero-change"]')?.textContent ?? "";
  const ticks = (host: HTMLElement) =>
    [...host.querySelectorAll("svg[role='img'] text")].map((node) => node.textContent ?? "");
  function button(host: HTMLElement, name: string) {
    // The mode toggle shows the axis unit (% or $) and is named Performance or Value.
    const found = [...host.querySelectorAll("button")].find(
      (node) => node.textContent === name || node.getAttribute("aria-label") === name,
    );
    assert.ok(found, name);
    return found;
  }
  async function click(node: Element) {
    await act(async () => {
      node.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
  }
  async function pointer(svg: Element, type: string, clientX: number) {
    await act(async () => {
      const event = new win.MouseEvent(type, { bubbles: true, clientX });
      Object.defineProperty(event, "pointerType", { value: "touch" });
      Object.defineProperty(event, "pointerId", { value: 1 });
      svg.dispatchEvent(event);
    });
  }

  it("opens on Performance (a % axis from 0%), and Value switches to dollars with add dots, remembered", async () => {
    win.localStorage.clear();
    const hero = await mountHero(market);
    const group = hero.host.querySelector('[role="group"][aria-label="Chart mode"]');
    assert.ok(group);
    assert.equal(button(hero.host, "Performance").getAttribute("aria-pressed"), "true");
    assert.equal(button(hero.host, "Performance").textContent, "%");
    assert.equal(button(hero.host, "Value").textContent, "$");
    assert.ok(ticks(hero.host).some((tick) => /%$/.test(tick)), ticks(hero.host).join(","));
    assert.equal(hero.host.querySelectorAll("[data-chart-add]").length, 0);

    await click(button(hero.host, "Value"));
    assert.equal(button(hero.host, "Value").getAttribute("aria-pressed"), "true");
    assert.ok(ticks(hero.host).some((tick) => /^\$/.test(tick)), ticks(hero.host).join(","));
    assert.equal(hero.host.querySelectorAll("[data-chart-add]").length, 1);
    // The headline is still the market move, not the jump from the add.
    assert.match(change(hero.host), /\+\$29\.00 \(\+20\.3%\)market move/);
    assert.equal(win.localStorage.getItem("slabhold:chart-mode:collection"), "value");
    await hero.unmount();

    const again = await mountHero(market);
    assert.equal(button(again.host, "Value").getAttribute("aria-pressed"), "true");
    await again.unmount();
    win.localStorage.clear();
  });

  it("switches range from the chips and remembers it", async () => {
    win.localStorage.clear();
    const hero = await mountHero(market);
    await click(button(hero.host, "1W"));
    assert.equal(button(hero.host, "1W").getAttribute("aria-pressed"), "true");
    assert.match(change(hero.host), /\+\$25\.00 \(\+9\.6%\)market move/);
    assert.equal(win.localStorage.getItem("slabhold:chart-range:collection"), "7d");
    await click(button(hero.host, "All"));
    assert.match(change(hero.host), /\+\$29\.00/);
    await hero.unmount();
    win.localStorage.clear();
  });

  it("updates the headline live to the scrubbed day's value and move, and snaps back to today on release", async () => {
    win.localStorage.clear();
    const hero = await mountHero(market);
    const svg = hero.host.querySelector("svg[role='img']");
    assert.ok(svg);
    assert.equal(headline(hero.host), "$285.00");
    // The left edge is the range's first day: $41 saved that day, no move yet.
    await pointer(svg, "pointerdown", 0);
    await settle(60);
    assert.equal(headline(hero.host), "$41.00");
    assert.match(change(hero.host), /\$0\.00 \(0\.0%\)· /);
    await pointer(svg, "pointerup", 0);
    await settle(20);
    assert.equal(headline(hero.host), "$285.00");
    assert.match(change(hero.host), /market move/);
    await hero.unmount();
  });

  it("says Added: <card> when a tap lands on an add dot in Value", async () => {
    win.localStorage.setItem("slabhold:chart-mode:collection", "value");
    const hero = await mountHero(market);
    const svg = hero.host.querySelector("svg[role='img']");
    const dot = hero.host.querySelector("[data-chart-add]");
    assert.ok(svg && dot);
    const x = Number(dot.getAttribute("cx"));
    await pointer(svg, "pointerdown", x);
    await settle(60);
    await pointer(svg, "pointerup", x);
    await settle(20);
    const note = hero.host.querySelector('[data-slot="add-note"]');
    assert.ok(note);
    assert.match(note.textContent ?? "", /^Added: Cam Ward PSA 10 · /);
    await hero.unmount();
    win.localStorage.clear();
  });
});
