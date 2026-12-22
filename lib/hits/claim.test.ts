import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requiresAccount, routeAccess } from "@/lib/auth/route-access";
import { safeNext } from "@/lib/auth/safe-next";
import { newScanId, parseScanHandoff, scanCardStart } from "@/lib/scan/handoff";
import { HIT_COPY, hitInvitePath, hitPath, hitShareText, isHitLink, type HitCard } from "./claim";
import { hitHandoff } from "./hit-handoff";

const ID = "11111111-1111-4111-8111-111111111111";
const card = (over: Partial<HitCard> = {}): HitCard => ({
  id: ID, ownerId: "owner", owner: { username: "breaker", displayName: "Breaker" }, playerName: "Test Player", sport: "Basketball", yearLabel: "2024-25", setBrand: "Test Set",
  cardNumber: "12", parallel: "Gold", serialRun: 10, isRookie: true, isAuto: false, isRelic: false,
  grade: "PSA 10", gradeQualifier: "", imageUrl: null, ...over,
});

describe("the claim link", () => {
  it("is the breaker's invite for this card, marked as a hit", () => {
    const url = new URL(hitInvitePath("breaker", ID, "abc123"), "https://slabhold.app");
    assert.equal(url.pathname, "/i/breaker");
    assert.equal(url.searchParams.get("card"), ID);
    assert.equal(url.searchParams.get("hit"), "1");
  });
  it("still opens the card before the invite code has loaded", () => {
    assert.match(hitInvitePath("breaker", ID, null), /card=.*hit=1/);
  });
  it("opens for someone with no account, and sign up comes back to it", () => {
    const path = hitPath("breaker", ID);
    assert.equal(routeAccess(path), "public");
    assert.equal(requiresAccount(path), false);
    assert.equal(safeNext(path), path);
  });
  it("only hit=1 is a hit", () => {
    assert.equal(isHitLink("1"), true);
    for (const value of [undefined, "0", "true", ["1", "1"]]) assert.equal(isHitLink(value), false);
  });
});

describe("the hit handed to Add card", () => {
  it("fills in every detail and never saves on its own", () => {
    const hit = hitHandoff(card(), "scan1");
    assert.equal(hit.autoSave, false);
    assert.equal(hit.playerName, "Test Player");
    assert.equal(hit.serialNo, "");
    assert.equal(hit.serialRun, 10);
    assert.equal(hit.grade?.company, "PSA");
    assert.equal(hit.grade?.number, "10");
    assert.deepEqual(new Set(Object.values(hit.sureness)), new Set(["sure"]));
  });
  it("never carries a cert number", () => {
    assert.equal(hitHandoff(card(), "s").grade?.certNumber, "");
  });
  it("reaches Add card with the same details, after a reload too", () => {
    const back = parseScanHandoff(JSON.stringify(hitHandoff(card(), newScanId())));
    assert.ok(back);
    const start = scanCardStart(back);
    assert.equal(start.form.playerName, "Test Player");
    assert.equal(start.form.yearLabel, "2024-25");
    assert.equal(start.form.setBrand, "Test Set");
    assert.equal(start.form.cardNumber, "12");
    assert.equal(start.form.parallel, "Gold");
    assert.equal(start.gradeCompany, "PSA");
    assert.equal(start.gradeNumber, "10");
    assert.equal(start.certNumber, "");
    assert.equal(start.isRookie, true);
  });
  it("asks for what the breaker left empty", () => {
    const hit = hitHandoff(card({ cardNumber: "", parallel: "" }), "s");
    assert.equal(hit.sureness.number, "unsure");
    assert.equal(hit.sureness.parallel, "unsure");
  });
  it("asks for a parallel the breaker wasn't sure of, and never passes the words along", () => {
    const hit = hitHandoff(card({ parallel: "Parallel (not sure)" }), "s");
    assert.equal(hit.parallel, "");
    assert.equal(hit.sureness.parallel, "unsure");
  });
  it("a raw card has no grade", () => {
    for (const grade of ["", "Raw"]) assert.equal(hitHandoff(card({ grade }), "s").grade, null);
  });
});

describe("the words", () => {
  it("skip a missing year or set, and avoid the words we don't use", () => {
    assert.equal(hitShareText(card({ yearLabel: "", setBrand: "" })), "Your hit is in: Test Player. Claim it here.");
    const all = [...Object.values(HIT_COPY).map((v) => (typeof v === "function" ? v("Sam") : v)), hitShareText(card())].join(" ");
    assert.doesNotMatch(all, /\b(free|best|AI|number one|flip|mail day|download|seconds|any card)\b/i);
  });
});
