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
    // Big enough on the sheet to see the slab: 96 to 110px tall.
    const tall = Number(/(?:^|\s)h-\[(\d+)px\]/.exec(host.querySelector("[data-hero-card]")?.className ?? "")?.[1]);
    assert.ok(tall >= 96 && tall <= 110, `hero card height ${tall}`);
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
    for (const words of [REVEAL_COPY.yourCard, "Puka Nacua", "2023 Donruss Optic", "#238", `${COMP_COPY.sales} · Stars`, QUICK_ADD_COPY.add]) {
      assert.ok(text.includes(words), words);
    }
    // No tags row under the name: the grade is on each sale row, and RC is not shown.
    assert.doesNotMatch(sheet?.querySelector('[data-slot="card-name"]')?.textContent ?? "", /PSA|RC/);
    assert.doesNotMatch(text, /\bRC\b/);
  });

  it("shows the card's two real sales and what it is worth, and no other price", async () => {
    const host = await mount(false);
    const rows = [...host.querySelectorAll('[data-slot="sale-row"]')].map((row) =>
      [...row.children].map((cell) => cell.textContent).join(" · "),
    );
    assert.deepEqual(rows, ["PSA 10 · Nov 17, 2026 · $99", "PSA 10 · Oct 24, 2026 · $86"]);
    const card = host.querySelector('[data-slot="value-card"]');
    assert.equal(card?.querySelector('[data-slot="worth"]')?.textContent, "Worth about $93");
    // The value line sits under the rows.
    const order = [...(card?.querySelectorAll('[data-slot="sale-row"], [data-slot="worth"]') ?? [])].map((node) => node.getAttribute("data-slot"));
    assert.deepEqual(order, ["sale-row", "sale-row", "worth"]);
    assert.deepEqual((host.textContent ?? "").match(/\$[\d.,]+/g), ["$99", "$86", "$93"]);
  });

  it("never says sample, and names no store or marketplace", async () => {
    const host = await mount(false);
    const said = `${host.textContent} ${[...host.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label")).join(" ")}`;
    assert.doesNotMatch(said, /sample/i);
    assert.doesNotMatch(said, /ebay|trawl|comc|goldin|whatnot|fanatics|pwcc|myslabs|alt\b/i);
    assert.doesNotMatch(said, /\b(best|AI|free|number one|flip|mail)\b|Quick Comp/i);
    assert.doesNotMatch(host.innerHTML, /teal|cyan|emerald/);
  });

  it("is drawn at full size, with no text under 12px, in a frame a 375x667 phone shows unshrunk", async () => {
    const { SCREEN_FRAMES } = await import("@/components/onboarding/intro/screens");
    // On a 375x667 screen the intro leaves the picture 339px of height. Taller, and it is shrunk to fit.
    assert.ok(SCREEN_FRAMES[1].height <= 339, `frame height ${SCREEN_FRAMES[1].height}`);
    assert.ok(SCREEN_FRAMES[1].width <= 343, `frame width ${SCREEN_FRAMES[1].width}`);
    const host = await mount(false);
    // Not a scaled-down screen: nothing is shrunk with a transform.
    for (const node of host.querySelectorAll<HTMLElement>("[style]")) assert.doesNotMatch(node.getAttribute("style") ?? "", /scale\(/);
    for (const node of host.querySelectorAll("*")) {
      if (!node.textContent || node.children.length > 0) continue;
      const sized = node.closest('[class*="text-"]');
      assert.ok(sized, `sized: ${node.textContent}`);
    }
    assert.doesNotMatch(host.innerHTML, /text-11\b|text-\[(?:\d|1[01])px\]|text-\[0?\.[0-6]\d*rem\]/);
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
