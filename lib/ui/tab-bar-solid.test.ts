import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const shell = read("components/app-shell.tsx");
const css = read("app/globals.css");
const nav = shell.slice(shell.indexOf('viewTransitionName: "app-nav"'), shell.indexOf("</nav>"));

describe("solid bottom tab bar", () => {
  it("is docked: full width, on the bottom edge, square corners", () => {
    assert.match(nav, /fixed inset-x-0 bottom-0 z-30/);
    assert.doesNotMatch(nav, /inset-x-2|inset-x-1|--tabbar-bottom|rounded-full max-|max-w-\[31rem\]/);
    assert.doesNotMatch(css, /--tabbar-bottom/);
    assert.match(css, /--tabbar-h: 3\.5rem;/);
  });

  it("is solid: page background in light, black in dark, no glass and no blur", () => {
    assert.match(nav, / bg-\[var\(--background\)\] /);
    assert.match(nav, / dark:bg-black"/);
    assert.doesNotMatch(nav, /\bglass\b|liquid-glass|backdrop-blur|chrome-bg|bg-[a-z-]+\/\d|shadow-\[0_-/);
  });

  it("fills the home-indicator area and keeps the tabs above it", () => {
    assert.match(nav, /pb-\[env\(safe-area-inset-bottom\)\]/);
    assert.match(nav, /h-\[var\(--tabbar-h\)\]/);
  });

  it("has a thin line across its top edge", () => {
    assert.match(nav, / border-t border-zinc-200 /);
    assert.match(nav, / dark:border-zinc-800 /);
  });

  it("has no sliding pill: the current tab is just brighter", () => {
    assert.doesNotMatch(nav, /data-tab-pill|glass-highlight|translateX/);
    assert.doesNotMatch(shell, /pillShown|pillIndex/);
    assert.match(nav, /bright \? "text-zinc-950 dark:text-white" : "text-zinc-500 dark:text-zinc-400"/);
    assert.doesNotMatch(nav, /transition-all/);
  });

  it("brightens the tab on the tap and forgets the tap once the path changes", () => {
    assert.match(shell, /if \(tapped && tapped\.from !== pathname\) setTapped\(null\);/);
    assert.match(shell, /setTapped\(\{ href, from: pathname \}\)/);
  });

  it("keeps every tab, its tour hook, the badge, scroll-to-top and the view transition", () => {
    assert.match(nav, /tabs\.map\(/);
    assert.equal((nav.match(/data-tour=\{tab\.tour\}/g) ?? []).length, 2);
    assert.equal((nav.match(/onClick=\{\(event\) => onTabClick\(event, tab\.href\)\}/g) ?? []).length, 2);
    assert.match(nav, /`Messages, \$\{messageBadge\} unread`/);
    assert.match(nav, /aria-label="Scan"/);
    // The raised purple Scan button.
    assert.match(nav, /-mt-4 grid h-12 w-12 place-items-center rounded-full bg-violet-600/);
  });

  it("leaves room under the page so the last row clears the bar and the Post button", () => {
    assert.match(shell, /pb-\[calc\(7\.5rem\+env\(safe-area-inset-bottom\)\)\]/);
    // The Post button sits above the bar: the bar is 3.5rem tall plus the safe area.
    assert.match(read("components/create-menu.tsx"), /bottom-\[calc\(5\.25rem\+env\(safe-area-inset-bottom\)\)\]/);
  });

  it("leaves the header and the side menu on glass", () => {
    assert.match(shell, /glass sticky top-0 z-20 bg-\[var\(--chrome-bg\)\][^`]*backdrop-blur-xl/);
    assert.match(read("components/side-menu.tsx"), /glass liquid-glass-panel absolute inset-y-0 left-0/);
  });
});
