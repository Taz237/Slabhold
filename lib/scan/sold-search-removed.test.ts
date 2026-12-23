import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BOTTOM_NAV } from "@/lib/ui/bottom-nav";
import { isRootScreen } from "@/lib/ui/nav-motion";
import { HUB_COPY } from "./entry";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** Every shipped source file under a folder: no tests, no fixtures. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, dir))) {
    const path = `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) out.push(...sources(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** Comments are for us; only what can reach the screen counts. */
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\{\/\*[\s\S]*?\*\/\}/gm, "");

describe("the sold-price search is gone from the product", () => {
  it("/comp always lands on Scan, and Scan takes no search", () => {
    const comp = read("app/(app)/comp/page.tsx");
    assert.match(comp, /redirect\("\/scan"\);/);
    assert.doesNotMatch(comp, /notFound|getAuthUserId|quickCompEnabled/);
    const scan = read("app/(app)/scan/page.tsx");
    assert.match(scan, /return <ScanHub start=\{scanStartFrom\(params\.start\)\} \/>;/);
    assert.doesNotMatch(scan, /QuickComp|quick-comp|search=/);
    assert.doesNotMatch(read("components/scan/scan-hub.tsx"), /\bsearch\?: ReactNode|\{search \?|QuickComp|quick-comp/);
  });

  it("its screens and its two routes are deleted", () => {
    for (const path of ["components/quick-comp", "app/api/quick-comp/suggest", "app/api/quick-comp/player", "lib/quick-comp/recent.ts", "lib/quick-comp/player-server.ts"]) {
      assert.equal(existsSync(join(root, path)), false, path);
    }
  });

  it("nothing shipped says Quick Comp or links to /comp", () => {
    for (const path of [...sources("app"), ...sources("components"), ...sources("lib/ui")]) {
      const shown = withoutComments(read(path));
      assert.doesNotMatch(shown, /Quick Comp/, path);
      if (path !== "app/(app)/comp/page.tsx") assert.doesNotMatch(shown, /["'`]\/comp["'`?]|for=comp/, path);
    }
  });

  it("the bar is Home, Face-off, Scan, Collection, Messages, and /comp is no tab root", () => {
    assert.deepEqual(BOTTOM_NAV.map((tab) => tab.label), ["Home", "Face-off", "Scan", "Collection", "Messages"]);
    assert.equal(isRootScreen("/comp"), false);
  });
});

describe("sold prices stay where a card is already in hand", () => {
  it("the scan result keeps its sold-price lookups", () => {
    for (const path of ["app/api/scan/solds/route.ts", "app/api/scan/comp/route.ts", "components/scan/confirm-sheet.tsx", "components/scan/comp-sheet.tsx", "lib/quick-comp/identity.ts", "lib/quick-comp/cache.ts", "lib/quick-comp/lookup.ts"]) {
      assert.ok(existsSync(join(root, path)), path);
    }
    const hub = read("components/scan/scan-hub.tsx");
    assert.match(hub, /fetch\("\/api\/scan\/solds"/);
    assert.match(hub, /fetch\(`\/api\/scan\/comp\?/);
    // Close or Scan another without adding: the sheet's own ways out are still wired.
    assert.match(hub, /onRetake=\{\(\) => void startScan\(\)\}/);
    assert.match(hub, /onClose=\{closeSheet\}/);
  });

  it("the typed Add card review still looks its price up, behind the same flag", () => {
    assert.ok(existsSync(join(root, "app/api/quick-comp/route.ts")));
    const review = read("components/add-card/review-value.tsx");
    assert.match(review, /enabled = quickCompEnabled\(\)/);
    assert.match(review, /createLookupGate\(\(identity\) => fetchQuickComp\(identity/);
    assert.match(read("next.config.ts"), /NEXT_PUBLIC_QUICK_COMP: process\.env\.NEXT_PUBLIC_QUICK_COMP === "1" \? "1" : ""/);
  });
});

describe("Scan screen copy", () => {
  it("is a headline and one short line", () => {
    assert.equal(HUB_COPY.title, "Scan");
    assert.equal(HUB_COPY.line, "See what it sold for.");
    assert.ok(HUB_COPY.line.split(" ").length <= 6);
    assert.equal(HUB_COPY.scan, "Scan a card");
    assert.equal(HUB_COPY.library, "Choose a photo");
    assert.equal(HUB_COPY.typeIt, "Type it instead");
  });

  it("uses none of the banned words", () => {
    for (const text of Object.values(HUB_COPY)) {
      assert.doesNotMatch(text, /\bbest\b|\bAI\b|\bfree\b|number one|\bflip\b|\bmail\b|next upgrade|Quick Comp|eBay|!/i, text);
    }
  });

  it("keeps the instruction in each fallback state", () => {
    assert.match(HUB_COPY.scannerDown, /Choose a photo or type the card in\.$/);
    assert.equal(HUB_COPY.readerSoon, "Card reading is in the iPhone app. Here, snap a photo and find the card by name.");
    assert.doesNotMatch(HUB_COPY.readerSoon, /coming|soon|yet/i);
    assert.match(HUB_COPY.cameraOffBody, /Settings/);
    assert.match(HUB_COPY.cameraOffManual, /open the Settings app, tap Slabhold and turn on Camera/);
    assert.match(HUB_COPY.readFailed, /Try again/);
  });
});
