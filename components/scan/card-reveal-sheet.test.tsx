import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ScanMatch } from "@/lib/scan/match";
import type { ConfirmSheetState } from "./confirm-sheet";

/**
 * The scan's "Your card" sheet as a card reveal: the card big and centered with a purple glow and
 * one shine, the name under it with the serial as a purple pill, a calm value card, chips whose pick
 * stands out, and Add to my collection pinned at the bottom with a short success moment.
 */

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/scan" });
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

expose("window", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("HTMLInputElement", win.HTMLInputElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("IS_REACT_ACT_ENVIRONMENT", true);

import { formatRelativeTime } from "@/lib/relative-time";
import { COMP_COPY, summarizeSales } from "@/lib/scan/comp";
import type { CompLookup } from "./comp-sheet";

type Props = {
  photo: string | null;
  state: ConfirmSheetState;
  lookup: CompLookup;
  onAdd: (match: ScanMatch, options: { save: boolean }) => void;
  onScanAnother: () => void;
  onSearch: () => void;
  onClose: () => void;
};

let CompSheet: ComponentType<Props>;
let ADD_SUCCESS_MS: number;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ CompSheet, ADD_SUCCESS_MS } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

const PHOTO = "data:image/png;base64,iVBORw0KGgo=";

async function mount(state: ConfirmSheetState) {
  const added: ScanMatch[] = [];
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(CompSheet, {
        photo: PHOTO,
        state,
        lookup: async () => ({ status: "unavailable" as const }),
        onAdd: (match) => {
          added.push(match);
        },
        onScanAnother: () => {},
        onSearch: () => {},
        onClose: () => {},
      }),
    );
  });
  // The reveal types in first: a tap on it goes on to the card.
  const label = host.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) await act(async () => label.click());
  const row = host.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (row) await act(async () => row.click());
  return {
    host,
    added,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button(name: string): HTMLButtonElement {
  const found = [...win.document.querySelectorAll("button")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name,
  );
  assert.ok(found, `button ${name}`);
  return found as HTMLButtonElement;
}

async function sleep(ms: number) {
  await act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
}

const withValue = (): ConfirmSheetState => ({ kind: "ready", matches: [fixtures.PREVIEW_SERIAL], solds: fixtures.PREVIEW_SOLDS_SERIAL });
const fewSales = (): ConfirmSheetState => ({ kind: "ready", matches: [fixtures.PREVIEW_SERIAL], solds: fixtures.PREVIEW_SOLDS_FEW });

describe("Your card: the card reveal", () => {
  it("the card leads: big and centered, a soft purple glow behind it, and one shine that rests under reduced motion", async () => {
    const view = await mount(withValue());
    try {
      const hero = view.host.querySelector<HTMLElement>('[data-slot="card-hero"]');
      assert.ok(hero, "the hero");
      assert.match(hero.className, /justify-center/);
      const frame = hero.querySelector<HTMLElement>("[data-hero-card]");
      assert.ok(frame);
      assert.match(frame.className, /w-\[45%\]/, "about 45% of the sheet wide");
      const img = frame.querySelector("img");
      assert.equal(img?.getAttribute("alt"), "Your scan of Victor Wembanyama");
      assert.ok(img?.getAttribute("width") && img.getAttribute("height"), "sized: no layout shift");
      const glow = hero.querySelector<HTMLElement>("[data-hero-glow]");
      assert.equal(glow?.getAttribute("aria-hidden"), "true");
      assert.match(glow?.className ?? "", /violet|124,58,237|7c3aed/i, "purple, never teal");
      assert.doesNotMatch(glow?.className ?? "", /teal|cyan|emerald/);
      const shine = hero.querySelector<HTMLElement>("[data-hero-shine]");
      assert.ok(shine);
      assert.match(shine.className, /motion-safe:animate-\[reveal-sweep-final_[^\]]*_both\]/, "once, on open");
      assert.doesNotMatch(shine.className, /(^|\s)animate-\[/, "no sweep under reduced motion");
      assert.doesNotMatch(shine.className, /infinite/);
    } finally {
      view.unmount();
    }
  });

  it("the name block: the player big, set and card # under it, and the serial as a purple pill", async () => {
    const view = await mount(withValue());
    try {
      const name = view.host.querySelector<HTMLElement>('[data-slot="card-name"]');
      assert.ok(name);
      assert.match(name.className, /text-center/);
      const player = name.querySelector<HTMLElement>('[data-slot="player"]');
      assert.equal(player?.textContent, "Victor Wembanyama");
      assert.match(player?.className ?? "", /text-\[1\.75rem\]/);
      assert.match(player?.className ?? "", /font-semibold/, "600 at most, never bold");
      assert.match(name.textContent ?? "", /2023-24 Panini Prizm/);
      assert.match(name.textContent ?? "", /#136/);
      const serial = name.querySelector<HTMLElement>('[data-slot="serial"]');
      assert.ok(serial);
      assert.equal(serial.textContent, "Numbered 16/99");
      assert.match(serial.className, /rounded-full/);
      assert.match(serial.className, /violet|#A78BFA/i);
      assert.match(serial.className, /tabular-nums/);
    } finally {
      view.unmount();
    }
  });

  it("a value reads big, on a clean value card, with the Trawl line small and muted", async () => {
    const view = await mount(withValue());
    try {
      const card = view.host.querySelector<HTMLElement>('[data-slot="value-card"]');
      assert.ok(card);
      assert.equal(card.dataset.state, "value");
      const price = card.querySelector<HTMLElement>('[data-slot="value-price"]');
      assert.match(price?.textContent ?? "", /^\$\d/);
      assert.match(price?.className ?? "", /text-\[2\.5rem\]/);
      assert.match(price?.className ?? "", /tabular-nums/);
      const credit = card.querySelector<HTMLElement>('[data-slot="credit"]');
      assert.match(credit?.textContent ?? "", /^Recent sold prices via Trawl · updated /);
      assert.match(credit?.className ?? "", /text-xs/);
      assert.match(credit?.className ?? "", /text-zinc-500/);
    } finally {
      view.unmount();
    }
  });

  it("updated is the check time on the credit line, and a missing check leaves that word off", async () => {
    const checked = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const sales = [58, 62, 64].map((price, index) => ({ price, soldAt: `2026-11-0${index + 2}T12:00:00Z` }));
    const withCheck = await mount({
      kind: "ready",
      matches: [fixtures.PREVIEW_SERIAL],
      solds: { status: "done", query: "preview", comp: summarizeSales(sales, { asOf: checked, source: "sold-cache" }) },
    });
    try {
      const card = withCheck.host.querySelector<HTMLElement>('[data-slot="value-card"]');
      assert.equal(card?.querySelector('[data-slot="credit"]')?.textContent, `${COMP_COPY.credit} · updated ${formatRelativeTime(checked)}`);
      assert.match(card?.textContent ?? "", /Based on 3 sales, Nov 2 to Nov 4/);
      assert.match(card?.textContent ?? "", /Nov 2/);
    } finally {
      withCheck.unmount();
    }

    const noCheck = await mount({
      kind: "ready",
      matches: [fixtures.PREVIEW_SERIAL],
      solds: { status: "done", query: "preview", comp: summarizeSales(sales, { asOf: null, source: "sold-cache" }) },
    });
    try {
      const card = noCheck.host.querySelector<HTMLElement>('[data-slot="value-card"]');
      assert.equal(card?.querySelector('[data-slot="credit"]')?.textContent, COMP_COPY.credit);
      assert.doesNotMatch(card?.querySelector('[data-slot="credit"]')?.textContent ?? "", /updated|Nov/);
      assert.match(card?.textContent ?? "", /Based on 3 sales, Nov 2 to Nov 4/);
    } finally {
      noCheck.unmount();
    }
  });

  it("not enough sales reads calm, never an error: the sales as tidy rows, date left and price right", async () => {
    const view = await mount(fewSales());
    try {
      const card = view.host.querySelector<HTMLElement>('[data-slot="value-card"]');
      assert.ok(card);
      assert.equal(card.dataset.state, "few");
      assert.equal(card.querySelector('[role="alert"]'), null);
      assert.doesNotMatch(card.innerHTML, /rose-|red-|amber-/, "no warning colors");
      assert.match(card.textContent ?? "", /Not enough recent sales for a value yet/);
      const rows = [...card.querySelectorAll<HTMLElement>('[data-slot="sale-row"]')];
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.match(row.className, /justify-between/);
        const [day, price] = [...row.children] as HTMLElement[];
        assert.match(day.textContent ?? "", /^[A-Z][a-z]{2} \d{1,2}$/, "the day first");
        assert.match(price.textContent ?? "", /^\$\d/, "the price last");
        assert.match(price.className, /tabular-nums/);
      }
      assert.match(card.querySelector('[data-slot="credit"]')?.textContent ?? "", /via Trawl · updated/);
    } finally {
      view.unmount();
    }
  });

  it("the picked chip stands out with a lift; the grade row scrolls smoothly with a fade at its edge", async () => {
    const view = await mount(withValue());
    try {
      for (const label of ["Parallel", "Grade"]) {
        const group = view.host.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`);
        assert.ok(group, label);
        assert.match(group.className, /overflow-x-auto/);
        assert.match(group.className, /scroll-smooth/);
        const picked = group.querySelector<HTMLElement>('[aria-pressed="true"]');
        assert.ok(picked, `${label}: one picked`);
        assert.match(picked.className, /aria-pressed:\[transform:translateY\(-2px\)\]/, "a slight lift");
        assert.match(picked.className, /motion-reduce:aria-pressed:\[transform:none\]/, "it rests under reduced motion");
        assert.match(picked.className, /aria-pressed:shadow-/);
        assert.match(picked.className, /aria-\[pressed=false\]:bg-transparent/, "the rest stay quiet");
        const fade = group.parentElement?.querySelector<HTMLElement>("[data-edge-fade]");
        assert.ok(fade, `${label}: a fade says there's more`);
        assert.equal(fade.getAttribute("aria-hidden"), "true");
        assert.match(fade.className, /pointer-events-none/);
      }
    } finally {
      view.unmount();
    }
  });

  it("Add to my collection is pinned at the bottom; Scan another and None of these stay quiet text buttons", async () => {
    const view = await mount(withValue());
    try {
      const bar = view.host.querySelector<HTMLElement>('[data-slot="add-bar"]');
      assert.ok(bar);
      assert.match(bar.className, /sticky/);
      assert.match(bar.className, /-bottom-4/, "flush with the sheet's bottom: the scroll area's padding undone");
      assert.ok(bar.contains(button("Add to my collection")));
      for (const name of ["Scan another", "None of these"]) {
        const quiet = button(name);
        assert.ok(!bar.contains(quiet), `${name} is not in the pinned bar`);
        assert.doesNotMatch(quiet.className, /bg-violet-600/, `${name} stays quiet`);
      }
    } finally {
      view.unmount();
    }
  });

  it("a tap on Add shows a check and a short pop first, then adds once", async () => {
    const view = await mount(withValue());
    try {
      const add = button("Add to my collection");
      await act(async () => add.click());
      assert.equal(view.added.length, 0, "the success moment plays first");
      assert.equal(add.dataset.added, "true");
      assert.ok(add.querySelector("svg"), "a check");
      assert.match(add.textContent ?? "", /Added to your collection/);
      assert.match(add.className, /motion-safe:animate-\[scan-add-pop/);
      assert.match(readFileSync(join(process.cwd(), "app/globals.css"), "utf8"), /@keyframes scan-add-pop/);
      await act(async () => add.click());
      await sleep(ADD_SUCCESS_MS + 60);
      assert.equal(view.added.length, 1, "added once, however many taps");
      assert.equal(view.added[0]?.parallel, "Blue");
      assert.ok(ADD_SUCCESS_MS <= 400, "short: never in the way");
    } finally {
      view.unmount();
    }
  });

  it("a card with something still to ask gets the check, but never says Added: Add card asks next", async () => {
    const { readyToSave } = await import("@/lib/scan/confirm");
    const open = { ...fixtures.PREVIEW_SERIAL, cardNumber: "" };
    assert.equal(readyToSave(open), false, "the fixture still needs its card #");
    const view = await mount({ kind: "ready", matches: [open], solds: fixtures.PREVIEW_SOLDS_SERIAL });
    try {
      const add = button("Add to my collection");
      await act(async () => add.click());
      assert.equal(add.dataset.added, "true");
      assert.ok(add.querySelector("svg"), "a check");
      assert.doesNotMatch(add.textContent ?? "", /Added/);
      await sleep(ADD_SUCCESS_MS + 60);
      assert.equal(view.added.length, 1);
    } finally {
      view.unmount();
    }
  });
});
