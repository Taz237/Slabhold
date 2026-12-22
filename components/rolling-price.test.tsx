import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { installDom } from "@/lib/test/dom";
import { rollCells } from "@/lib/ui/price-roll";
import { PriceMemory, PriceWaiting, RollingPrice, loadPriceRoll } from "./rolling-price";

const { win, state } = installDom();
let createRoot: typeof import("react-dom/client").createRoot;
before(async () => {
  ({ createRoot } = await import("react-dom/client"));
  await loadPriceRoll();
});

/** jsdom has no layout and no animations: give the price a box, and count what would play. */
let played = 0;
const proto = win.HTMLElement.prototype as unknown as { animate?: unknown };
const rect = { left: 0, top: 0, width: 20, height: 40 } as DOMRect;
proto.animate = () => {
  played += 1;
  return {};
};
win.HTMLElement.prototype.getBoundingClientRect = () => rect;
win.Range.prototype.getBoundingClientRect = () => rect;
after(() => {
  delete proto.animate;
});

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  played = 0;
  state.reducedMotion = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const show = (price: string | null, key?: string) =>
  act(async () => {
    root.render(<PriceMemory>{price == null ? <PriceWaiting /> : <RollingPrice key={key}>{price}</RollingPrice>}</PriceMemory>);
  });
const copy = () => host.querySelector<HTMLElement>("[data-price-roll]");
const realText = () => host.querySelector("p")?.firstChild?.nodeValue;

describe("rolling price: the wheels", () => {
  it("lines cents up with cents and holds the digits that did not change", () => {
    const { cells, down } = rollCells("$95.00", "$105.00");
    assert.equal(down, false);
    assert.deepEqual(cells.map((cell) => cell.char).join(""), "$105.00");
    assert.deepEqual(cells[2].strip, ["9", "0"]);
    assert.equal(cells[3].strip, null, "5 stays 5");
    assert.equal(cells[5].strip, null);
  });

  it("turns down for a lower price, and each wheel ends on the real digit", () => {
    const { cells, down } = rollCells("$34.00", "$31.50");
    assert.equal(down, true);
    assert.deepEqual(cells[2].strip, ["4", "3", "2", "1"]);
    for (const cell of cells) if (cell.strip) assert.equal(cell.strip.at(-1), cell.char);
  });

  it("a first price slides each character in, and a range rolls like a price", () => {
    assert.ok(rollCells(null, "$34").cells.every((cell) => cell.strip?.[0] === ""));
    const { cells } = rollCells("~$20–$35", "~$20–$38");
    assert.deepEqual(cells.filter((cell) => cell.strip).map((cell) => cell.char), ["8"]);
  });
});

describe("rolling price: when it rolls", () => {
  it("keeps the wheels out of the first load, which the card skeleton is part of", () => {
    const source = readFileSync(new URL("./rolling-price.tsx", import.meta.url), "utf8");
    assert.match(source, /import type \{ rollPrice \}/);
    assert.match(source, /await import\("@\/lib\/ui\/price-roll"\)/);
  });

  it("is the plain price in the server's HTML", () => {
    assert.equal(renderToStaticMarkup(<RollingPrice className="x">$195.00</RollingPrice>), '<p class="x">$195.00</p>');
  });

  it("leaves the first painted price still, then rolls when it changes", async () => {
    await show("$34.00");
    assert.equal(played, 0);
    await show("$36.00");
    assert.equal(played, 1, "one digit changed, one wheel");
    assert.equal(realText(), "$36.00", "the real price is there from the first frame");
    assert.equal(copy()?.getAttribute("aria-hidden"), "true");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
    assert.equal(copy(), null);
    assert.equal(host.querySelector("p")!.style.color, "");
    assert.equal(host.textContent, "$36.00");
  });

  it("slides in after a skeleton, and stays still when another part shows the same price", async () => {
    await show(null);
    await show("$34.00");
    assert.ok(played > 0);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 700)));
    played = 0;
    await show("$34.00", "the chart took over");
    assert.equal(played, 0);
  });

  it("a second change mid-roll never leaves an old copy behind", async () => {
    await show("$34.00");
    await show("$36.00");
    await show("$41.00");
    assert.equal(host.querySelectorAll("[data-price-roll]").length, 1);
    assert.equal(realText(), "$41.00");
  });

  it("Reduce Motion: the new price is simply there", async () => {
    state.reducedMotion = true;
    await show(null);
    await show("$34.00");
    await show("$36.00");
    assert.equal(played, 0);
    assert.equal(copy(), null);
    assert.equal(host.textContent, "$36.00");
  });

  it("outside a PriceMemory it never rolls", async () => {
    await act(async () => root.render(<RollingPrice>$1</RollingPrice>));
    await act(async () => root.render(<RollingPrice>$2</RollingPrice>));
    assert.equal(played, 0);
  });
});
