import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingPage } from "@/components/landing-page";
import { EMPTY_MEDIA } from "@/lib/landing/media";
import { withLandingContexts } from "@/lib/test/landing-fixtures";

const GRADERS = /\b(PSA|BGS|SGC|CGC|Beckett)\b/i;
const GRADER_LOOKS = /#C8102E|#E4E7EB|#B9BEC6|#111113|#1F5FBF|repeating-linear-gradient\(90deg/i;
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("no sample slabs", () => {
  it("draws no sample slab on the landing page at all: no teal, no grader look", () => {
    const html = renderToStaticMarkup(withLandingContexts(createElement(LandingPage, { media: EMPTY_MEDIA })));
    assert.match(html, /data-hero-card="none"/);
    assert.doesNotMatch(html, /data-hero-slabs|>Sample slabs</);
    for (const title of ["Your grail", "Rookie auto", "Short print"]) assert.doesNotMatch(html, new RegExp(title));
    assert.doesNotMatch(html, GRADERS);
    assert.doesNotMatch(html, GRADER_LOOKS);
    assert.doesNotMatch(html, /teal/i);
    // The made-up slabs are gone; the landing page never imports them.
    for (const file of ["components/landing-page.tsx", "components/landing/landing-timeline.tsx", "components/landing/sections.tsx"]) {
      assert.doesNotMatch(read(file), /sample-cards|SAMPLE_SLABS/, file);
    }
  });

  it("keeps onboarding's sample card generic: no grader, no player, no price, and it says Sample", () => {
    const source = read("components/onboarding/first-scan-demo.tsx");
    assert.doesNotMatch(source, GRADERS);
    assert.doesNotMatch(source, /\$\d/);
    assert.match(source, />Sample</);
  });

  it("has no Quick Comp demo left to name a grader on", () => {
    assert.equal(existsSync(join(process.cwd(), "components/landing/showcase/quick-comp-demo.tsx")), false);
    assert.doesNotMatch(read("components/landing/showcase/sample-data.ts"), /SAMPLE_QUERY/);
  });
});
