import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("root layout site verification", () => {
  it("renders the Google Search Console verification meta tag", () => {
    const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
    assert.match(
      layout,
      /verification: \{ google: "Ggk-vKv6n_tZKKP-_oxg1vSLAoBIBpRGJljoMzbHo0M" \}/,
    );
  });
});
