import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupHeadline, notificationAction } from "@/lib/social/notification-copy";
import { groupNotifications, unreadGroupCount, unreadNotificationIds } from "@/lib/social/group-notifications";
import { groupHref, notificationHref } from "@/lib/social/notification-href";
import { mapNotificationRow } from "@/lib/social/inbox-pages";
import type { Notification, Profile } from "@/lib/social/types";
import { catalogCardHref, focusFirst, parseCardFocus } from "./card-link";

const CARD = "00000000-0000-4000-8000-000000000040";
const CARD_2 = "00000000-0000-4000-8000-000000000041";
const COMMENT = "00000000-0000-4000-8000-000000000060";

let n = 0;
function note(partial: Partial<Notification>): Notification {
  n += 1;
  return {
    id: `n${n}`,
    recipientId: "me",
    actorId: "a1",
    kind: "card_like",
    postId: null,
    preview: null,
    href: null,
    metadata: { card_id: CARD },
    createdAt: "2026-12-09T12:00:00.000Z",
    read: false,
    ...partial,
  };
}

const people = new Map<string, Profile>([
  ["a1", { id: "a1", username: "kev", displayName: "Kev" } as Profile],
  ["a2", { id: "a2", username: "sam", displayName: "Sam" } as Profile],
]);

describe("Catalog card links", () => {
  it("opens the Catalog at a card, and at a comment on it", () => {
    assert.equal(catalogCardHref(CARD), `/catalog?card=${CARD}`);
    assert.equal(catalogCardHref(CARD, COMMENT), `/catalog?card=${CARD}&comment=${COMMENT}`);
  });

  it("opens the plain Catalog for anything that isn't an id", () => {
    for (const bad of [null, undefined, "", "abc", `${CARD}&tab=following`, "../login", 7]) {
      assert.equal(catalogCardHref(bad), "/catalog");
    }
    assert.equal(catalogCardHref(CARD, "javascript:alert(1)"), `/catalog?card=${CARD}`);
  });

  it("reads ?card= and ?comment= back, and a comment needs its card", () => {
    assert.deepEqual(parseCardFocus({ card: CARD, comment: COMMENT }), { cardId: CARD, commentId: COMMENT });
    assert.deepEqual(parseCardFocus({ card: [CARD.toUpperCase()] }), { cardId: CARD, commentId: null });
    assert.deepEqual(parseCardFocus({ card: CARD, comment: "nope" }), { cardId: CARD, commentId: null });
    assert.equal(parseCardFocus({ comment: COMMENT }), null);
    assert.equal(parseCardFocus({ card: "nope" }), null);
    assert.equal(parseCardFocus({}), null);
  });

  it("puts the linked card first and never shows it twice", () => {
    const cards = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.deepEqual(focusFirst(cards, { id: "b" }).map((card) => card.id), ["b", "a", "c"]);
    assert.deepEqual(focusFirst(cards, { id: "z" }).map((card) => card.id), ["z", "a", "b", "c"]);
    assert.deepEqual(focusFirst(cards, null), cards);
  });
});

describe("card notifications in the list", () => {
  it("says who liked or commented on your card", () => {
    assert.equal(notificationAction("card_like"), "liked your card");
    assert.equal(notificationAction("card_comment"), "commented on your card");
    assert.equal(groupHeadline("card_like", ["Kev"]), "Kev liked your card");
    assert.equal(groupHeadline("card_like", ["Kev", "Sam"]), "Kev and Sam liked your card");
    assert.equal(groupHeadline("card_comment", ["Kev"]), "Kev commented on your card");
    // Brand words that never appear in copy.
    for (const kind of ["card_like", "card_comment"] as const) {
      assert.doesNotMatch(notificationAction(kind), /\b(best|ai|free|number one)\b/i);
    }
  });

  it("a heart links to that card and a comment links to that comment", () => {
    assert.equal(notificationHref({ kind: "card_like", postId: null, cardId: CARD }), `/catalog?card=${CARD}`);
    assert.equal(
      notificationHref({ kind: "card_comment", postId: null, cardId: CARD, commentId: COMMENT }),
      `/catalog?card=${CARD}&comment=${COMMENT}`,
    );
    const [liked] = groupNotifications([note({})]);
    assert.equal(groupHref(liked, people), `/catalog?card=${CARD}`);
    const [commented] = groupNotifications([note({ kind: "card_comment", metadata: { card_id: CARD, comment_id: COMMENT } })]);
    assert.equal(groupHref(commented, people), `/catalog?card=${CARD}&comment=${COMMENT}`);
  });

  it("builds the link from the ids, never from the stored column", () => {
    const [group] = groupNotifications([note({ href: "https://example.com/phish" })]);
    assert.equal(groupHref(group, people), `/catalog?card=${CARD}`);
    assert.equal(notificationHref({ kind: "card_like", postId: null, storedHref: "//evil.example" }), "/catalog");
    assert.equal(notificationHref({ kind: "card_comment", postId: null, cardId: "nope" }), "/catalog");
  });

  it("reads the row the database writes", () => {
    const mapped = mapNotificationRow({
      id: "n-row",
      recipient_id: "me",
      actor_id: "a1",
      kind: "card_comment",
      post_id: null,
      preview: "Clean card",
      href: `/catalog?card=${CARD}&comment=${COMMENT}`,
      metadata: { card_id: CARD, comment_id: COMMENT },
      created_at: "2026-12-09T12:00:00.000Z",
      read: false,
    });
    assert.equal(mapped.kind, "card_comment");
    const [group] = groupNotifications([mapped]);
    assert.equal(group.preview, "Clean card");
    assert.equal(groupHref(group, people), `/catalog?card=${CARD}&comment=${COMMENT}`);
  });

  it("groups hearts per card, and keeps each comment its own row", () => {
    const groups = groupNotifications([
      note({ actorId: "a1" }),
      note({ actorId: "a2" }),
      note({ actorId: "a1", metadata: { card_id: CARD_2 } }),
      note({ kind: "card_comment", actorId: "a1", metadata: { card_id: CARD, comment_id: COMMENT } }),
      note({ kind: "card_comment", actorId: "a1", metadata: { card_id: CARD, comment_id: CARD_2 } }),
    ]);
    const hearts = groups.filter((group) => group.kind === "card_like");
    assert.equal(hearts.length, 2, "one row per card");
    assert.deepEqual(hearts.map((group) => group.actorIds.length).sort(), [1, 2]);
    assert.equal(groups.filter((group) => group.kind === "card_comment").length, 2, "one row per comment");
  });

  it("counts on the bell until read, like every other notice", () => {
    const notes = [note({}), note({ kind: "card_comment", metadata: { card_id: CARD, comment_id: COMMENT } })];
    assert.equal(unreadGroupCount(notes), 2);
    assert.equal(unreadNotificationIds(notes).length, 2);
    assert.equal(unreadGroupCount(notes.map((item) => ({ ...item, read: true }))), 0);
  });
});
