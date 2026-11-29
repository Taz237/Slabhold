import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sitemapExcludesPlayer } from "./sitemap-exclude";
import { sitemapPlayerHref, sitemapPlayerName } from "./sitemap-player";

describe("sitemap player pages", () => {
  it("skips a name with digits", () => {
    for (const name of ["Jalen Hurts 2020 Select", "2024 Prizm", "Malik Nabers #322", "Player 1"]) {
      assert.equal(sitemapPlayerName(name), null, name);
      assert.equal(sitemapPlayerHref(name, "Football"), null, name);
    }
  });

  it("skips a set, a weight class and other text that is not a name", () => {
    for (const name of [
      "Light Heavyweight",
      "Welterweight",
      "Heavyweight Champion",
      "Panini Prizm",
      "Topps Chrome",
      "Silver Prizm Rookie",
      "Unknown",
      "",
      "   ",
    ]) {
      assert.equal(sitemapPlayerName(name), null, name);
    }
  });

  it("prefers the listed spelling for a player we know", () => {
    assert.equal(sitemapPlayerName("JALEN HURTS"), "Jalen Hurts");
    assert.equal(sitemapPlayerName("jalen  hurts"), "Jalen Hurts");
    assert.equal(sitemapPlayerHref("JALEN HURTS", "Football"), "/p/jalen-hurts");
  });

  it("keeps a plain name we don't list, when the link helper can link it", () => {
    assert.equal(sitemapPlayerName("Zebulon Quartermaine"), "Zebulon Quartermaine");
    assert.equal(sitemapPlayerHref("Zebulon Quartermaine", "Baseball"), "/p/zebulon-quartermaine");
  });

  it("leaves Andrew Painter out, however it is typed", () => {
    for (const name of ["Andrew Painter", "ANDREW PAINTER", "andrew painter", "Andrew  Painter"]) {
      assert.equal(sitemapExcludesPlayer(name), true, name);
      assert.equal(sitemapPlayerHref(name, "Baseball"), null, name);
    }
    assert.equal(sitemapExcludesPlayer("Andrew Painterly"), false);
    assert.equal(sitemapExcludesPlayer(null), false);
  });
});
