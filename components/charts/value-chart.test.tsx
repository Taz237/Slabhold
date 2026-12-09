import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { ValueChart, type ChartPoint } from "@/components/charts/value-chart";
import { ValueSpark } from "@/components/charts/value-spark";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

/** Fires once on observe with a 300px box, like a phone-width chart. */
class FixedResizeObserver {
  constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.callback([{ contentRect: { width: 300 } }]);
  }
  disconnect() {}
}

expose("window", win);
expose("self", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("SVGElement", win.SVGElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("MouseEvent", win.MouseEvent);
expose("ResizeObserver", FixedResizeObserver);
expose("IS_REACT_ACT_ENVIRONMENT", true);

after(() => win.close());

const points: ChartPoint[] = [
  { date: "2026-10-01", value: 41 },
  { date: "2026-10-10", value: 120, marker: "+ Jordan Love PSA 10" },
  { date: "2026-10-20", value: 200 },
  { date: "2026-10-30", value: 285 },
];

async function mount(element: ReturnType<typeof createElement>) {
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(element);
  });
  return { host, root };
}

function pointer(target: Element, type: string, clientX: number) {
  const event = new win.MouseEvent(type, { bubbles: true, clientX });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  Object.defineProperty(event, "pointerId", { value: 1 });
  target.dispatchEvent(event);
}

async function frame() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}

describe("ValueChart scrub", () => {
  it("maps a press and drag to the nearest point, and snaps back on release", async () => {
    const seen: (ChartPoint | null)[] = [];
    const { host, root } = await mount(
      createElement(ValueChart, {
        points,
        tone: "up",
        ariaLabel: "Collection value $285.00, up 595% past 30 days",
        onScrub: (point: ChartPoint | null) => seen.push(point),
      }),
    );
    const svg = host.querySelector("svg");
    assert.ok(svg);
    assert.equal(svg.getAttribute("aria-label"), "Collection value $285.00, up 595% past 30 days");
    assert.equal(svg.style.touchAction, "pan-y");

    // Plot is 300 - 44 = 256 wide over 29 days: Oct 10 sits near x = 79.
    pointer(svg, "pointerdown", 80);
    await frame();
    assert.equal(seen.at(-1)?.value, 120);
    assert.match(host.textContent ?? "", /\+ Jordan Love PSA 10/);

    pointer(svg, "pointermove", 250);
    await frame();
    assert.equal(seen.at(-1)?.value, 285);

    pointer(svg, "pointerup", 250);
    await frame();
    assert.equal(seen.at(-1), null);

    await act(async () => root.unmount());
  });

  it("draws three quiet y labels, at most four dates, an ATH label, and one latest dot", async () => {
    const { host, root } = await mount(
      createElement(ValueChart, { points, tone: "up", ariaLabel: "x", showAth: true }),
    );
    const labels = [...host.querySelectorAll("text")].map((node) => node.textContent ?? "");
    const money = labels.filter((label) => /^\$\d+$/.test(label));
    assert.ok(money.length >= 2 && money.length <= 3, labels.join(","));
    const dates = labels.filter((label) => /^[A-Z][a-z]{2} \d+$/.test(label));
    assert.ok(dates.length >= 2 && dates.length <= 4, labels.join(","));
    assert.ok(labels.includes("ATH $285"), labels.join(","));
    // The latest point plus its pulse ring. No dot on every point.
    assert.ok(host.querySelectorAll("circle").length <= 2);
    await act(async () => root.unmount());
  });

  it("moves with the arrow keys for keyboard users", async () => {
    const seen: (ChartPoint | null)[] = [];
    const { host, root } = await mount(
      createElement(ValueChart, { points, tone: "up", ariaLabel: "x", onScrub: (point: ChartPoint | null) => seen.push(point) }),
    );
    const svg = host.querySelector("svg");
    assert.ok(svg);
    await act(async () => {
      svg.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    assert.equal(seen.at(-1)?.value, 285);
    await act(async () => {
      svg.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(seen.at(-1), null);
    await act(async () => root.unmount());
  });
});

describe("ValueSpark", () => {
  it("draws a line for two points and nothing broken for one", () => {
    const two = renderToStaticMarkup(createElement(ValueSpark, { id: "a", points, tone: "down", ariaLabel: "Down 5%" }));
    assert.match(two, /<path d="M/);
    assert.match(two, /text-zinc-500/);
    assert.doesNotMatch(two, /rose|emerald/);
    const one = renderToStaticMarkup(
      createElement(ValueSpark, { id: "b", points: points.slice(0, 1), tone: "up", ariaLabel: "One day" }),
    );
    assert.doesNotMatch(one, /<path/);
    assert.match(one, /aria-label="One day"/);
  });
});
