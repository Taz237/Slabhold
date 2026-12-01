import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { installDom } from "@/lib/test/dom";

const { win } = installDom();
const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

type Call = { node: Element; keyframes: Keyframe[] };

function spyAnimate() {
  const calls: Call[] = [];
  const proto = win.Element.prototype as unknown as { animate?: unknown };
  const had = Object.getOwnPropertyDescriptor(proto, "animate");
  proto.animate = function (this: Element, keyframes: Keyframe[]) {
    calls.push({ node: this, keyframes });
    return { cancel() {}, pause() {}, play() {}, finished: Promise.resolve(), playState: "finished" };
  };
  return {
    calls,
    restore() {
      if (had) Object.defineProperty(proto, "animate", had);
      else delete proto.animate;
    },
  };
}

let cleanup = () => {};

async function mount(motion: boolean) {
  const { ScanVisual } = await import("@/components/onboarding/intro/screens");
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(ScanVisual, { motion })));
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
  };
  return host;
}

afterEach(() => {
  cleanup();
  cleanup = () => {};
});

describe("onboarding intro, screen 2: the Scan flow", () => {
  it("scans the welcome hero's own slab photo, in the frame and on the sheet", async () => {
    const { HERO_SLAB_FILE } = await import("@/lib/landing/media");
    const host = await mount(false);
    const photos = [...host.querySelectorAll("img")];
    assert.equal(photos.length, 2);
    for (const photo of photos) {
      assert.equal(photo.getAttribute("src"), `/${HERO_SLAB_FILE}`);
      // The slab is shown whole: never cropped to the card's 5:7.
      assert.match(photo.className, /object-contain/);
      assert.doesNotMatch(photo.className, /object-cover/);
    }
    assert.ok(host.querySelector("[data-scan-frame] img"), "the card is in the frame");
    assert.ok(host.querySelector("[data-scan-sheet] [data-hero-card] img"), "and on the sheet");
  });

  it("draws the scan page's own frame corners", async () => {
    const host = await mount(false);
    const corners = [...host.querySelectorAll("[data-frame-corner]")];
    assert.equal(corners.length, 4);
    const hub = read("components/scan/scan-hub.tsx");
    const listed = [...hub.matchAll(/^\s+"((?:top|bottom|right)-0 [^"]+border-[tblr]-2)",$/gm)].map((match) => match[1]);
    assert.equal(listed.length, 4, "scan-hub.tsx still lists four corners");
    for (const corner of listed) {
      assert.ok(corners.some((node) => node.className.includes(corner)), corner);
    }
  });

  it("uses the result sheet's own words, and names the card as its slab reads", async () => {
    const { REVEAL_COPY } = await import("@/lib/scan/reveal");
    const { COMP_COPY } = await import("@/lib/scan/comp");
    const { QUICK_ADD_COPY } = await import("@/lib/scan/quick-add");
    const host = await mount(false);
    const sheet = host.querySelector("[data-scan-sheet]");
    const text = sheet?.textContent ?? "";
    for (const words of [REVEAL_COPY.yourCard, "Puka Nacua", "2023 Donruss Optic", "#238", "PSA 10", "RC", COMP_COPY.sales, "Stars", COMP_COPY.credit, QUICK_ADD_COPY.add]) {
      assert.ok(text.includes(words), words);
    }
  });

  it("shows sale rows with no dollar amounts, and never says sample", async () => {
    const host = await mount(false);
    const rows = [...host.querySelectorAll('[data-slot="sale-row"]')];
    assert.equal(rows.length, 3);
    for (const row of rows) assert.equal(row.textContent, "");
    const said = `${host.textContent} ${[...host.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label")).join(" ")}`;
    assert.doesNotMatch(said, /\$/);
    assert.doesNotMatch(said, /sample/i);
    assert.doesNotMatch(said, /\b(best|AI|free|number one|flip|mail)\b|Quick Comp/i);
    assert.doesNotMatch(host.innerHTML, /teal|cyan|emerald/);
  });

  it("is one picture: nothing in it takes focus", async () => {
    const host = await mount(false);
    assert.equal(host.querySelectorAll("button, a, input, [tabindex]").length, 0);
    assert.ok(host.querySelector('[role="img"][aria-label]'));
  });

  it("with motion: the card slides into the frame, a sweep crosses it, then the sheet slides up", async () => {
    const spy = spyAnimate();
    try {
      const host = await mount(true);
      const moved = (selector: string) => spy.calls.find((call) => call.node === host.querySelector(selector));
      assert.match(String(moved("[data-scan-frame] img")?.keyframes[0]?.transform), /translateY\(/);
      assert.match(String(moved("[data-scan-sheet]")?.keyframes[0]?.transform), /translateY\(100%\)/);
      assert.ok(host.querySelector("[data-frame-sweep]"), "the scan sweep");
    } finally {
      spy.restore();
    }
  });

  it("with reduced motion: a still final frame, the sheet already up", async () => {
    const spy = spyAnimate();
    try {
      const host = await mount(false);
      assert.equal(spy.calls.length, 0);
      assert.equal(host.querySelector("[data-frame-sweep]"), null);
      assert.equal(host.querySelector("[data-hero-shine]"), null);
      assert.ok(host.querySelector("[data-scan-sheet]"));
    } finally {
      spy.restore();
    }
  });
});
