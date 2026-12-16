import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ScanGrade, ScanMatch } from "@/lib/scan/match";
import type { ConfirmSheetState } from "./confirm-sheet";

/**
 * Typing a cert on the scan result. Fixtures only. No grading company is contacted.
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

let TypeCert: ComponentType<{ grade: ScanGrade | null; onSave: (grade: ScanGrade) => void }>;
let CardPrice: ComponentType<{
  photo: string | null;
  matches: ScanMatch[];
  solds?: { status: "done"; comp: { status: "none" }; query: null };
  lookup: () => Promise<{ status: "none" }>;
  onAdd: (match: ScanMatch, options: { save: boolean }) => void;
  onScanAnother: () => void;
  onSearch: () => void;
}>;
let CompSheet: ComponentType<{
  photo: string | null;
  state: ConfirmSheetState;
  lookup: () => Promise<{ status: "none" }>;
  onAdd: (match: ScanMatch, options: { save: boolean }) => void;
  onScanAnother: () => void;
  onSearch: () => void;
  onClose: () => void;
}>;
let ADD_SUCCESS_MS = 0;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ TypeCert } = await import("./type-cert"));
  ({ CardPrice, CompSheet, ADD_SUCCESS_MS } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

function button(name: string): HTMLButtonElement | undefined {
  return [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === name) as HTMLButtonElement | undefined;
}

describe("Type the cert number", () => {
  it("asks for the number, the grader and the grade, then saves them on the card", async () => {
    const saved: ScanGrade[] = [];
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const grade: ScanGrade = { company: "", number: "", qualifier: "", certNumber: "", authentic: false, autoGrade: "" };
    await act(async () => {
      root.render(createElement(TypeCert, { grade, onSave: (next) => saved.push(next) }));
    });
    try {
      const open = button("Type the cert number");
      assert.ok(open);
      assert.match(open.className, /min-h-11/);
      await act(async () => open.click());
      const input = host.querySelector("input");
      assert.ok(input);
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "12345678");
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
        input.dispatchEvent(new win.Event("change", { bubbles: true }));
      });
      await act(async () => button("PSA")?.click());
      await act(async () => button("10")?.click());
      const save = button("Save cert");
      assert.ok(save);
      assert.equal(save.disabled, false);
      await act(async () => save.click());
      assert.equal(saved.length, 1);
      assert.equal(saved[0].certNumber, "12345678");
      assert.equal(saved[0].company, "PSA");
      assert.equal(saved[0].number, "10");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("a slab result saves the typed cert on add, and a raw card does not ask", async () => {
    const added: ScanMatch[] = [];
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const slab: ScanMatch = { ...fixtures.PREVIEW_SLAB, grade: { ...fixtures.PREVIEW_SLAB.grade!, certNumber: "" } };
    const state: ConfirmSheetState = { kind: "ready", matches: [slab], solds: { status: "done", comp: { status: "none" }, query: null } };
    await act(async () => {
      root.render(
        createElement(CompSheet, {
          photo: null,
          state,
          lookup: async () => ({ status: "none" as const }),
          onAdd: (match) => added.push(match),
          onScanAnother: () => {},
          onSearch: () => {},
          onClose: () => {},
        }),
      );
    });
    try {
      const label = host.querySelector<HTMLElement>('[data-reveal="label"]');
      if (label) await act(async () => label.click());
      const open = button("Type the cert number");
      assert.ok(open, "a slab with no cert asks");
      await act(async () => open.click());
      const input = host.querySelector("input");
      assert.ok(input);
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "87654321");
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
      await act(async () => button("Save cert")?.click());
      assert.match(host.textContent ?? "", /4321/, "the cert's last 4 show");
      await act(async () => button("Add to my collection")?.click());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ADD_SUCCESS_MS + 40));
      });
      assert.equal(added[0]?.grade?.certNumber, "87654321");
      assert.equal(added[0]?.grade?.company, "PSA");
      assert.equal(added[0]?.grade?.number, "10");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("tapping another card drops the typed cert, so Add does not grade that card", async () => {
    const added: ScanMatch[] = [];
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const slab: ScanMatch = { ...fixtures.PREVIEW_SLAB, grade: { ...fixtures.PREVIEW_SLAB.grade!, certNumber: "" } };
    const raw: ScanMatch = { ...fixtures.PREVIEW_SERIAL, grade: null };
    await act(async () => {
      root.render(
        createElement(CardPrice, {
          photo: null,
          matches: [slab, raw],
          solds: { status: "done", comp: { status: "none" }, query: null },
          lookup: async () => ({ status: "none" as const }),
          onAdd: (match) => added.push(match),
          onScanAnother: () => {},
          onSearch: () => {},
        }),
      );
    });
    try {
      await act(async () => button("Type the cert number")?.click());
      const input = host.querySelector("input");
      assert.ok(input);
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "87654321");
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
      await act(async () => button("Save cert")?.click());
      assert.match(host.textContent ?? "", /4321/);
      const other = [...host.querySelectorAll("button")].find((node) => node.textContent?.includes(raw.playerName));
      assert.ok(other, `the other card: ${host.textContent?.slice(0, 400)}`);
      await act(async () => (other as HTMLElement).click());
      assert.match(host.textContent ?? "", new RegExp(raw.playerName));
      assert.doesNotMatch(host.textContent ?? "", /4321/, "the typed cert does not move to the other card");
      assert.equal(host.textContent?.includes("Cert"), false);
      await act(async () => button("Add to my collection")?.click());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ADD_SUCCESS_MS + 40));
      });
      assert.equal(added[0]?.playerName, raw.playerName);
      assert.equal(added[0]?.grade, null);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
