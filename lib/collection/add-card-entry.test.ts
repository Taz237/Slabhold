import assert from "node:assert/strict";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { join } from "node:path";
import { CollectionHeader } from "@/components/collection-header";
import { FirstCardWelcome } from "@/components/first-card-welcome";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const focusRing = /focus-visible:ring-2/;

describe("Add a card on Collection", () => {
  it("is the main call to action when the collection is empty", () => {
    // Empty Collection: their own slab (a picture, hidden from screen readers), one friendly line and Scan.
    const full = renderToStaticMarkup(createElement(FirstCardWelcome, { handle: "wax_room", joined: "2026-12-01T00:00:00Z" }));
    assert.match(full, /aria-hidden="true"[\s\S]*@wax_room[\s\S]*2026/);
    const html = full.slice(full.lastIndexOf("<p "));
    assert.match(html, />Your collection starts with one card\.</);
    assert.match(html, /href="\/scan"/);
    assert.match(html, /Scan a card</);
    assert.match(html, /min-h-12/);
    assert.match(html, focusRing);
    assert.equal(html.match(/<a /g)?.length, 1, "one button, no other prompts");
    assert.equal(html.match(/<p /g)?.length, 1, "one line");
    assert.doesNotMatch(html, /Follow collectors|first post|Add your first card|teal/);
  });

  it("stays in the header when the collection has cards", () => {
    const html = renderToStaticMarkup(createElement(CollectionHeader));
    assert.match(html, /href="\/cards\/new"/);
    assert.match(html, />Add a card</);
    assert.match(html, /min-h-11/);
    assert.match(html, focusRing);
    assert.match(html, /flex-wrap/);
    assert.doesNotMatch(html, /Mail Day/);
    assert.doesNotMatch(html, /\/mail-day/);

    // Empty: the header row. With cards: the hero, which carries Add a card.
    const dash = read("components/dashboard.tsx");
    const header = dash.indexOf("<CollectionHeader");
    const hero = dash.indexOf("<PortfolioHero");
    const welcome = dash.indexOf("<FirstCardWelcome");
    const cards = dash.indexOf("<CollectionGrid");
    assert.ok(header > 0 && hero > header && welcome > hero && cards > hero);
    assert.match(read("components/portfolio-hero.tsx"), /<AddCardLink \/>/);
    const emptyBranch = dash.indexOf("cards.length === 0 ? (", hero);
    assert.ok(emptyBranch > header);
    assert.ok(welcome > emptyBranch);
  });

  it("does not offer Mail Day from the header or the create menu", () => {
    const html = renderToStaticMarkup(createElement(CollectionHeader));
    assert.doesNotMatch(html, /Mail Day/);
    assert.doesNotMatch(html, /href="\/mail-day"/);
    assert.match(html, />Add a card</);
    const menu = read("components/create-menu.tsx");
    assert.doesNotMatch(menu, /Mail Day/);
    assert.doesNotMatch(menu, /\/mail-day/);
    assert.match(menu, />\s*Post\s*</);
    assert.match(menu, />\s*Add card\s*</);
  });

  it("is also in the create menu and the side menu; the camera tab is Scan, the one way to add or price a card", () => {
    const menu = read("components/create-menu.tsx");
    assert.match(menu, /href="\/cards\/new"/);
    assert.match(menu, />\s*Add card\s*</);
    assert.match(menu, /aria-label="Post"/);
    assert.match(menu, />\s*Post\s*</);
    assert.doesNotMatch(menu, /Mail Day/);
    assert.doesNotMatch(menu, /\/mail-day/);
    const more = read("lib/ui/side-menu.ts");
    assert.match(more, /href: "\/cards\/new", label: "Add card"/);
    const shell = read("components/app-shell.tsx");
    assert.match(read("lib/ui/bottom-nav.ts"), /href: "\/scan", label: "Scan"/);
    assert.match(shell, /BOTTOM_NAV/);
    assert.match(shell, /aria-label="Scan"/);
    assert.match(shell, />\s*Scan\s*</);
  });
});
