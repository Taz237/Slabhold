import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("logged-out polish: welcome", () => {
  it("offers a skip link that lands on the page's main content", () => {
    const page = read("components/landing-page.tsx");
    assert.match(page, /<a href="#lp-main" className="lp-skip">\s*Skip to content\s*<\/a>/);
    assert.match(page, /<main id="lp-main"/);
    const skip = read("app/landing.css").match(/\.lp-skip \{[^}]*\}/)?.[0] ?? "";
    assert.match(skip, /min-height: 44px;/);
  });

  it("ends the screens on the right edge on desktop, however many there are", () => {
    const desktop = read("app/landing.css").split("@media (min-width: 1024px)")[1] ?? "";
    assert.match(desktop, /\.lp-screens \{\s*justify-content: end;\s*\}/);
    assert.match(desktop, /\.lp-screens\[data-screens="2"\] \{\s*grid-template-columns: repeat\(2, minmax\(0, 260px\)\);/);
    assert.match(desktop, /\.lp-feed \{\s*margin-left: auto;\s*\}/);
  });

  it("keeps long lines from leaving a lone last word", () => {
    const css = read("app/landing.css");
    for (const name of ["lp-sub", "lp-line"]) {
      assert.match(css.match(new RegExp(`\\.${name} \\{[^}]*\\}`))?.[0] ?? "", /text-wrap: pretty;/, name);
    }
  });
});

describe("logged-out polish: login and signup", () => {
  const form = read("components/auth-form.tsx");

  it("names every field so browsers and password managers can fill them", () => {
    for (const name of ["email", "password", "username", "name"]) assert.match(form, new RegExp(`name="${name}"`), name);
  });

  it("shows the password length hint only when making a password, never on log in", () => {
    assert.match(form, /placeholder=\{autoComplete === "new-password" \? "At least 6 characters" : undefined\}/);
  });

  it("reads form errors out loud", () => {
    assert.doesNotMatch(form, /\{error \? <p className=/);
    assert.match(form, /\{error \? <p role="alert" className=\{errorText\}>/);
  });

  it("puts Create an account ahead of the resend link on log in", () => {
    assert.ok(form.indexOf("Create an account") < form.indexOf("{CONFIRM_RESEND_LINK}"));
  });

  it("gives the main button a hover state", () => {
    assert.match(form.match(/const primaryButton =\s*"[^"]*"/)?.[0] ?? "", /hover:bg-violet-500/);
  });
});

describe("logged-out polish: add to home screen", () => {
  const step = read("components/onboarding/install-step.tsx");

  it("balances the title so it never leaves one word on its own line", () => {
    assert.match(step, /<h2 id=\{titleId\} className="[^"]*text-balance[^"]*">/);
  });

  it("gives the main button a hover state", () => {
    assert.match(step.match(/const primaryButton =\s*"[^"]*"/)?.[0] ?? "", /hover:bg-violet-500/);
  });
});
