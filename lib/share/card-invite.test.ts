import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  INVITE_SHARE_TEXT,
  cardInvitePath,
  cardShareState,
  cardStoryFilename,
  cardStoryPath,
  inviteCardId,
  inviteShareMessage,
  invitePath,
  withShareRef,
} from "./links";

const CARD = "3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f";
const CODE = "0123456789abcdef0123456789abcdef";

describe("a shared card's link is the owner's invite link", () => {
  it("is /i/<username>?c=<code>&card=<id>", () => {
    assert.equal(cardInvitePath("Maya", CARD, CODE), `/i/maya?c=${CODE}&card=${CARD}`);
    assert.equal(cardInvitePath("@maya", CARD, CODE.toUpperCase()), `/i/maya?c=${CODE}&card=${CARD}`);
  });

  it("still opens the card with no code yet (no follow-back, like a bare invite)", () => {
    assert.equal(cardInvitePath("maya", CARD), `/i/maya?card=${CARD}`);
    assert.equal(cardInvitePath("maya", CARD, "not-a-code"), `/i/maya?card=${CARD}`);
  });

  it("is the plain invite link when the card id isn't one", () => {
    assert.equal(cardInvitePath("maya", "../admin", CODE), invitePath("maya", CODE));
    assert.equal(cardInvitePath("maya", "", CODE), invitePath("maya", CODE));
  });

  it("keeps both params once the share marker is added", () => {
    const url = new URL(withShareRef(`https://slabhold.app${cardInvitePath("maya", CARD, CODE)}`));
    assert.equal(url.pathname, "/i/maya");
    assert.equal(url.searchParams.get("c"), CODE);
    assert.equal(url.searchParams.get("card"), CARD);
    assert.equal(url.searchParams.get("ref"), "share");
  });

  it("reads the card id back off the link, and nothing else", () => {
    assert.equal(inviteCardId(CARD), CARD);
    assert.equal(inviteCardId(CARD.toUpperCase()), CARD);
    for (const bad of [undefined, null, "", "abc", ["x"], `${CARD}/../x`, "javascript:alert(1)"]) {
      assert.equal(inviteCardId(bad), null);
    }
  });
});

describe("cardShareState", () => {
  it("shares a public card as the invite link, with the portrait and Stories images", () => {
    assert.deepEqual(cardShareState({ isPublic: true, username: "Maya", cardId: CARD, inviteCode: CODE }), {
      kind: "share",
      path: `/i/maya?c=${CODE}&card=${CARD}`,
      imagePath: `/api/share-image/card/${CARD}`,
      storyPath: `/api/share-image/card/${CARD}/story`,
    });
  });

  it("gives a private card no link and no image of either size", () => {
    const state = cardShareState({ isPublic: false, username: "maya", cardId: CARD, inviteCode: CODE });
    assert.equal(state.kind, "private");
    assert.equal(JSON.stringify(state).includes(CARD), false);
    assert.equal(JSON.stringify(state).includes(CODE), false);
  });
});

describe("the Stories image", () => {
  it("has its own 9:16 route and file name", () => {
    assert.equal(cardStoryPath(CARD), `/api/share-image/card/${CARD}/story`);
    assert.equal(cardStoryFilename(), "slabhold-card-story.png");
  });
});

describe("invite copy", () => {
  it("says the line, then the link", () => {
    assert.equal(INVITE_SHARE_TEXT, "Come see my cards on Slabhold.");
    assert.equal(inviteShareMessage("https://slabhold.app/i/maya"), "Come see my cards on Slabhold. https://slabhold.app/i/maya");
  });

  it("never uses the words we don't say", () => {
    assert.doesNotMatch(INVITE_SHARE_TEXT, /\b(best|free|AI|number one|flip|mail)\b/i);
  });
});
