import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { ValueChart, type ChartPoint } from "@/components/charts/value-chart";
import { ValueSpark } from "@/components/charts/value-spark";
import { chartHaptic, pressAt, release, scrubTo, type ScrubState } from "@/components/charts/value-chart-scrub";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

/** The chart's box width, as a ResizeObserver would report it. */
let boxWidth = 300;
class SizedResizeObserver {
  constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.callback([{ contentRect: { width: boxWidth } }]);
  }
  disconnect() {}
}

/** Every IntersectionObserver the charts make, so a test can scroll them in and out. */
const observers: FakeIntersectionObserver[] = [];
class FakeIntersectionObserver {
  node: Element | null = null;
  constructor(private callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {
    observers.push(this);
  }
  observe(node: Element) {
    this.node = node;
  }
  disconnect() {}
  show(on: boolean) {
    act(() => this.callback([{ isIntersecting: on, intersectionRatio: on ? 1 : 0 }]));
  }
}

let reduce = false;
let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(win, "matchMedia", {
  configurable: true,
  value: (query: string) => ({ matches: query.includes("reduce") ? reduce : false, addEventListener() {}, removeEventListener() {} }),
});
Object.defineProperty(win.document, "visibilityState", { configurable: true, get: () => visibility });

expose("window", win);
expose("self", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("SVGElement", win.SVGElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("MouseEvent", win.MouseEvent);
expose("KeyboardEvent", win.KeyboardEvent);
expose("ResizeObserver", SizedResizeObserver);
expose("IntersectionObserver", FakeIntersectionObserver);
expose("requestAnimationFrame", win.requestAnimationFrame.bind(win));
expose("cancelAnimationFrame", win.cancelAnimationFrame.bind(win));
expose("IS_REACT_ACT_ENVIRONMENT", true);

after(() => win.close());

let mounted: { root: Root; host: HTMLElement }[] = [];
afterEach(() => {
  for (const { root, host } of mounted) {
    act(() => root.unmount());
    host.remove();
  }
  mounted = [];
  observers.length = 0;
  boxWidth = 300;
  reduce = false;
  visibility = "visible";
});

async function mount(element: ReturnType<typeof createElement>) {
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(element));
  mounted.push({ root, host });
  return {
    host,
    rerender: (next: ReturnType<typeof createElement>) => act(async () => root.render(next)),
  };
}

function pointer(target: Element, type: string, clientX: number) {
  const event = new win.MouseEvent(type, { bubbles: true, clientX });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  Object.defineProperty(event, "pointerId", { value: 1 });
  target.dispatchEvent(event);
}

async function wait(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

const points: ChartPoint[] = [
  { date: "2026-10-01", value: 41 },
  { date: "2026-10-10", value: 120, marker: "+ Jordan Love PSA 10" },
  { date: "2026-10-20", value: 200 },
  { date: "2026-10-30", value: 285 },
];
describe("chart axes", () => {
  function labels(host: HTMLElement) {
    return [...host.querySelectorAll("text")].map((node) => node.textContent ?? "");
  }

  it("gives a minimal chart 3 round y labels", async () => {
    const { host } = await mount(createElement(ValueChart, { points, tone: "accent", ariaLabel: "x", minimal: true }));
    const money = labels(host).filter((label) => /^\$/.test(label));
    assert.equal(money.length, 3, money.join(","));
    for (const label of money) assert.match(label, /^\$[\d,]+$/);
  });

  it("shows 2 dates at 320 wide and 3 at 390", async () => {
    const dates = (host: HTMLElement) => labels(host).filter((label) => /^[A-Z][a-z]{2} \d+$/.test(label));
    boxWidth = 320;
    const narrow = await mount(createElement(ValueChart, { points, tone: "up", ariaLabel: "x" }));
    assert.equal(dates(narrow.host).length, 2);
    boxWidth = 390;
    const wide = await mount(createElement(ValueChart, { points, tone: "up", ariaLabel: "x" }));
    assert.equal(dates(wide.host).length, 3);
  });

  it("hides a y label within 12px of the median pill", async () => {
    const { medianLayers } = await import("@/components/charts/median-layer");
    const { host } = await mount(
      createElement(ValueChart, {
        points,
        tone: "up",
        ariaLabel: "x",
        refLine: { value: 150, label: "Median $150.00" },
        layers: medianLayers,
      }),
    );
    const all = labels(host);
    assert.ok(all.includes("Median $150.00"));
    assert.ok(!all.includes("$150"), all.join(","));
    assert.ok(all.includes("$50") && all.includes("$250"), all.join(","));
  });

  it("draws a range baseline at the first value, dashed only when the line is down", async () => {
    const up = await mount(createElement(ValueChart, { points, tone: "up", ariaLabel: "x" }));
    const base = up.host.querySelector("[data-chart-baseline]");
    assert.ok(base);
    assert.equal(base.getAttribute("stroke-dasharray"), null);
    const down = await mount(createElement(ValueChart, { points: [...points].reverse().map((p, i) => ({ ...p, date: points[i].date })), tone: "down", ariaLabel: "x" }));
    assert.ok(down.host.querySelector("[data-chart-baseline]")?.getAttribute("stroke-dasharray"));
  });
});

describe("chart draw-in and pulse", () => {
  it("waits until on screen, draws once, and never replays on a re-render or range change", async () => {
    const first = createElement(ValueChart, { points, tone: "up", ariaLabel: "x", morphKey: "30d" });
    const { host, rerender } = await mount(first);
    const line = () => host.querySelector("[data-chart-line]");
    assert.equal(line()?.getAttribute("class"), "chart-draw-wait");
    assert.equal(line()?.getAttribute("pathLength"), "1");
    observers[0].show(true);
    assert.equal(line()?.getAttribute("class"), "chart-draw");
    const node = line();
    await rerender(createElement(ValueChart, { points: points.slice(1), tone: "up", ariaLabel: "x", morphKey: "7d" }));
    observers[0].show(false);
    observers[0].show(true);
    assert.equal(line(), node, "the same path, so its animation does not restart");
    assert.equal(line()?.getAttribute("class"), "chart-draw");
  });

  it("draws the final frame with no draw class and no pulse under reduced motion", async () => {
    reduce = true;
    const { host } = await mount(createElement(ValueChart, { points, tone: "up", ariaLabel: "x" }));
    observers[0]?.show(true);
    assert.equal(host.querySelector("[data-chart-line]")?.getAttribute("class"), null);
    assert.equal(host.querySelector(".chart-pulse"), null);
    assert.equal(host.querySelector(".chart-draw-fill, .chart-draw-fill-wait"), null);
  });

  it("pauses the pulse off screen and in a hidden tab, and hides it while scrubbing", async () => {
    const { host } = await mount(createElement(ValueChart, { points, tone: "up", ariaLabel: "x", onScrub: () => {} }));
    const box = host.querySelector(".chart-surface");
    assert.ok(box);
    assert.ok(host.querySelector(".chart-pulse"));
    assert.equal(box.hasAttribute("data-chart-paused"), true, "paused until seen");
    observers[0].show(true);
    assert.equal(box.hasAttribute("data-chart-paused"), false);
    observers[0].show(false);
    assert.equal(box.hasAttribute("data-chart-paused"), true);
    observers[0].show(true);
    visibility = "hidden";
    act(() => {
      win.document.dispatchEvent(new win.Event("visibilitychange"));
    });
    assert.equal(box.hasAttribute("data-chart-paused"), true);
    visibility = "visible";
    act(() => {
      win.document.dispatchEvent(new win.Event("visibilitychange"));
    });
    assert.equal(box.hasAttribute("data-chart-paused"), false);

    const svg = host.querySelector("svg");
    assert.ok(svg);
    pointer(svg, "pointerdown", 80);
    await wait();
    assert.equal(host.querySelector(".chart-pulse"), null);
  });
});

describe("chart tooltip", () => {
  it("shows only the date (and what was added) on the collection, since the headline shows the value", async () => {
    const { host } = await mount(
      createElement(ValueChart, { points, tone: "up", ariaLabel: "x", onScrub: () => {}, tooltip: "date" }),
    );
    const svg = host.querySelector("svg");
    assert.ok(svg);
    pointer(svg, "pointerdown", 80);
    await wait();
    const tip = host.querySelector("[data-chart-tip]");
    assert.equal(tip?.textContent, "Oct 10 · + Jordan Love PSA 10");
    assert.doesNotMatch(tip?.textContent ?? "", /\$/);
    pointer(svg, "pointerup", 80);
    await wait();
    assert.equal(host.querySelector("[data-chart-tip]"), null);
  });
});

describe("chart haptic", () => {
  function state(xs: number[]): ScrubState {
    const activeRef = { current: null as number | null };
    return {
      xs,
      withDots: false,
      selectedIndex: -1,
      pressed: { current: true },
      frame: { current: 0 },
      activeRef,
      lastTick: { current: 0 },
      select: (index) => {
        activeRef.current = index;
      },
    };
  }

  it("ticks once per new point, at most every 40ms, never on release", async () => {
    const calls: number[] = [];
    Object.defineProperty(win.navigator, "vibrate", { configurable: true, value: (ms: number) => calls.push(ms) });
    try {
      const s = state([0, 50, 100]);
      pressAt(s, 0, "touch");
      assert.equal(calls.length, 1);
      pressAt(s, 2, "touch");
      assert.equal(calls.length, 1, "same point, no tick");
      pressAt(s, 100, "touch");
      assert.equal(calls.length, 1, "a new point inside 40ms is throttled");
      await new Promise((resolve) => setTimeout(resolve, 50));
      scrubTo(s, 50, "touch");
      await wait(40);
      assert.equal(calls.length, 2);
      release(s);
      assert.equal(calls.length, 2, "no tick on release");
      assert.deepEqual(calls, [4, 4]);
    } finally {
      delete (win.navigator as { vibrate?: unknown }).vibrate;
    }
  });

  it("does not throw without navigator.vibrate", () => {
    assert.equal("vibrate" in win.navigator, false);
    assert.doesNotThrow(() => chartHaptic());
  });
});
describe("ValueSpark end dot", () => {
  it("ends 2+ points with a dot, and draws nothing for one", () => {
    const two = renderToStaticMarkup(createElement(ValueSpark, { id: "a", points, tone: "up", ariaLabel: "Up" }));
    assert.equal((two.match(/data-spark-end/g) ?? []).length, 1);
    assert.match(two, /stop-opacity="0\.26"/);
    const one = renderToStaticMarkup(createElement(ValueSpark, { id: "b", points: points.slice(0, 1), tone: "up", ariaLabel: "One" }));
    assert.doesNotMatch(one, /data-spark-end|<path/);
  });

  it("keeps a small move small with minSpan", async () => {
    const { sparkPaths } = await import("@/components/charts/value-spark");
    const flat = [
      { date: "2026-10-01", value: 100 },
      { date: "2026-10-30", value: 100.5 },
    ];
    const loose = sparkPaths(flat, 24).end;
    const tight = sparkPaths(flat, 24, 5).end;
    assert.ok(loose && tight);
    // Without a minimum the half-dollar fills the box; with $5 it sits near the middle.
    assert.ok(loose.y < 6, String(loose.y));
    assert.ok(tight.y > 8 && tight.y < 14, String(tight.y));
  });
});
