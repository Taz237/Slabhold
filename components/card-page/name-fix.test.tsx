import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/** The fix is offered, never applied for the owner, and only a card that needs it loads the player list. */
describe("the name fix on the owner's card page", () => {
  const page = readFileSync("components/card-detail.tsx", "utf8");
  const publicPage = readFileSync("components/public-card-view.tsx", "utf8");

  it("shows only for a wrong-looking name, as its own chunk, on the owner's page", () => {
    assert.match(page, /!editing && nameLooksWrong\(card\.playerName\) \? \(\s*<NameFix/);
    assert.match(page, /lazyPart\(\(\) => import\("@\/components\/card-page\/name-fix"\)/);
    assert.doesNotMatch(publicPage, /NameFix/);
  });

  it("renames only from a tap", () => {
    const fix = readFileSync("components/card-page/name-fix.tsx", "utf8");
    assert.match(fix, /onClick=\{\(\) => \(player \? onRename\(player\) : onEdit\(\)\)\}/);
    assert.doesNotMatch(fix, /useEffect/);
  });
});
