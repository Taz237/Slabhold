import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { CollectionContext } from "@/components/collection-provider";
import { installDom } from "@/lib/test/dom";
import type { SportsCard } from "@/lib/types";

const { win } = installDom();

function card(id: string): SportsCard {
  return {
    id,
    playerName: "Fixture Player",
    year: 2024,
    yearLabel: "2024",
    setBrand: "Prizm",
    setIsCustom: false,
    cardNumber: "12",
    noNumber: false,
    grade: "Raw",
    parallel: "",
    conditionType: "raw",
    parallelIsCustom: false,
    serialRun: null,
    serialNo: null,
    isRookie: false,
    isAuto: false,
    isRelic: false,
    gradeQualifier: "",
    certNumber: "",
    sport: "Basketball",
    purchasePrice: null,
    purchaseDate: "",
    estimatedSellPrice: 0,
    sellPrice: null,
    sellDate: null,
    notes: "",
    photoDataUrl: null,
    accent: "#7c5cff",
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
  };
}

function collection(cards: SportsCard[], loadFailed = false) {
  return {
    ready: true,
    loaded: true,
    loadFailed,
    cards,
    syncError: null,
    getCard: () => undefined,
    addCard: () => {
      throw new Error("export does not save");
    },
    updateCard: () => {
      throw new Error("export does not save");
    },
    removeCard: () => {
      throw new Error("export does not save");
    },
    reload: async () => cards,
  };
}

async function render(value: ReturnType<typeof collection>) {
  const { createRoot } = await import("react-dom/client");
  const { ExportCollection } = await import("./export-collection");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        CollectionContext.Provider,
        { value: value as never },
        createElement(ExportCollection) as ReactNode,
      ),
    );
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button(host: HTMLElement): HTMLButtonElement {
  const found = host.querySelector("button");
  assert.ok(found, "export button");
  return found;
}

describe("Export collection", () => {
  it("says there is nothing to export, and does not make a file", async () => {
    let shared = 0;
    Object.defineProperty(win.navigator, "share", {
      configurable: true,
      value: async () => {
        shared += 1;
      },
    });
    const view = await render(collection([]));
    try {
      await act(async () => {
        button(view.host).click();
      });
      assert.equal(view.host.querySelector("[role='status']")?.textContent, "No cards to export yet");
      assert.equal(shared, 0);
      assert.equal(view.host.querySelector("a"), null);
    } finally {
      view.unmount();
    }
  });

  it("shares the signed-in collector's card, and does not call the value route for a local id", async () => {
    const shared: string[] = [];
    const fetched: string[] = [];
    Object.defineProperty(win.navigator, "share", {
      configurable: true,
      value: async (data: { files?: File[]; title?: string }) => {
        const file = data.files?.[0];
        shared.push(`${data.title ?? ""}|${file?.name ?? ""}|${file ? await file.text() : ""}`);
      },
    });
    Object.defineProperty(win.navigator, "canShare", { configurable: true, value: () => true });
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async (url: unknown) => {
      fetched.push(String(url));
      return new Response("{}", { status: 500 });
    }) as typeof fetch;
    const view = await render(collection([card("local-card")]));
    try {
      await act(async () => {
        button(view.host).click();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      assert.equal(view.host.querySelector("[role='status']"), null);
      assert.deepEqual(fetched, []);
      assert.equal(shared.length, 1);
      assert.match(shared[0], /^Slabhold collection\|slabhold-collection-\d{4}-\d{2}-\d{2}\.csv\|/);
      assert.match(shared[0], /Fixture Player,2024,Prizm,12/);
      assert.doesNotMatch(shared[0], /local-card/);
    } finally {
      globalThis.fetch = previousFetch;
      view.unmount();
    }
  });

  it("does not offer an empty file when the collection failed to load", async () => {
    const view = await render(collection([], true));
    try {
      await act(async () => {
        button(view.host).click();
      });
      assert.match(view.host.querySelector("[role='status']")?.textContent ?? "", /Couldn't load your collection/);
    } finally {
      view.unmount();
    }
  });
});
