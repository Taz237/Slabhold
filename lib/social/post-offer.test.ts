import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POST_IT_COPY, asksProfileChoice, postItCaption, showsPostIt } from "@/lib/social/post-it";
import { POST_OFFER_TTL_MS, createPostOffers } from "@/lib/social/post-offer";

const offerFor = (cardId: string, at = 1000) => ({ cardId, at, saved: Promise.resolve(), stored: () => ({ id: cardId }) });

describe("Post it: the offer after an add", () => {
  it("one add leaves one offer, taken once", () => {
    const offers = createPostOffers();
    offers.offer(offerFor("a"));
    assert.equal(offers.take(1500)?.cardId, "a");
    assert.equal(offers.take(1600), null, "never twice");
  });

  it("never offers the same card twice, even if it is saved again", () => {
    const offers = createPostOffers();
    offers.offer(offerFor("a"));
    offers.take(1500);
    offers.offer(offerFor("a", 2000));
    assert.equal(offers.take(2100), null);
  });

  it("a run of adds ends in one offer, for the last card", () => {
    const offers = createPostOffers();
    for (const id of ["a", "b", "c"]) offers.offer(offerFor(id));
    assert.equal(offers.take(1500)?.cardId, "c");
    assert.equal(offers.take(1600), null, "not one per card");
  });

  it("a card page only takes its own card's offer", () => {
    const offers = createPostOffers();
    offers.offer(offerFor("b"));
    assert.equal(offers.take(1500, "a"), null);
    assert.equal(offers.take(1500, "b")?.cardId, "b");
  });

  it("drops an offer nobody saw for a while", () => {
    const offers = createPostOffers();
    offers.offer(offerFor("a", 0));
    assert.equal(offers.take(POST_OFFER_TTL_MS + 1), null);
    assert.equal(offers.take(1), null);
  });

  it("a dropped card (the first card has its own prompt) is never offered", () => {
    const offers = createPostOffers();
    offers.offer(offerFor("a"));
    offers.drop("a");
    assert.equal(offers.take(1500), null);
    offers.offer(offerFor("a", 2000));
    assert.equal(offers.take(2100), null);
  });
});

describe("Post it: the caption and the rules", () => {
  it("fills in player, year and set, and nothing private", () => {
    assert.equal(
      postItCaption({ playerName: "Fixture Player", yearLabel: "2023", year: 2023, setBrand: "Donruss Optic" }),
      "Added Fixture Player 2023 Donruss Optic to the collection",
    );
    assert.equal(postItCaption({ playerName: " Fixture  Player ", yearLabel: "", year: 2019, setBrand: "" }), "Added Fixture Player 2019 to the collection");
    assert.equal(postItCaption({}), "Added a card to the collection");
    assert.ok(postItCaption({ playerName: "x".repeat(400) }).length <= 280);
  });

  it("shows only for a signed-in collector who may post and hasn't posted this card", () => {
    const base = { hasCard: true, signedIn: true, mayPost: true, alreadyPosted: false };
    assert.equal(showsPostIt(base), true);
    assert.equal(showsPostIt({ ...base, alreadyPosted: true }), false);
    assert.equal(showsPostIt({ ...base, mayPost: false }), false);
    assert.equal(showsPostIt({ ...base, hasCard: false }), false);
    assert.equal(showsPostIt({ ...base, signedIn: false }), false);
  });

  it("asks about the profile only for a private card with no saved answer", () => {
    assert.equal(asksProfileChoice({ cardIsPublic: false, choice: null }), true);
    assert.equal(asksProfileChoice({ cardIsPublic: false, choice: false }), false);
    assert.equal(asksProfileChoice({ cardIsPublic: false, choice: true }), false);
    assert.equal(asksProfileChoice({ cardIsPublic: true, choice: null }), false);
  });

  it("copy stays plain", () => {
    for (const text of Object.values(POST_IT_COPY)) {
      assert.doesNotMatch(text, /\bfree\b|\bbest\b|\bAI\b|number one|mail day|!/i, text);
    }
  });
});
