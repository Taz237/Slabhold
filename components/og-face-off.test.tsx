import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { faceOffPreviewNode, faceOffStoryNode, storyHeadline } from "@/components/og-face-off";
import { renderFaceOffOg } from "@/components/og-frame";
import type { FaceCard, Side, Votes } from "@/lib/face-off/game";
import type { DayResults, ResultPair } from "@/lib/face-off/results";

const card = (n: number) => ({ id: `c${n}`, player: `Player ${n}`, imageUrl: "", href: `/u/secret-owner/cards/c${n}`, owner: { id: `o${n}`, username: "secret-owner" } }) as unknown as FaceCard;
const pair = (slot: number, votes: Votes, mine: Side | null = null): ResultPair => ({ id: `m${slot}`, slot, a: card(slot * 2 - 1), b: card(slot * 2), votes, mine, owned: null });
const day = (matchups: ResultPair[], viewerId: string | null = "v"): DayResults => ({ day: "2026-12-23", latest: true, viewerId, matchups });
const text = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(<>{node}</>).replace(/<[^>]+>/g, "\n");

describe("Face-off pictures", () => {
  const five = [pair(1, { a: 8, b: 3 }, "a"), pair(2, { a: 2, b: 9 }, "a"), pair(3, { a: 1, b: 0 }), pair(4, { a: 3, b: 3 }, "b"), pair(5, { a: 7, b: 4 }, "a")];

  it("the Story says how many I called, and never brags about none", () => {
    assert.equal(storyHeadline(day(five)), "I called 2 of 3");
    assert.equal(storyHeadline(day([pair(1, { a: 3, b: 0 }, "b")])), "Wednesday's winners");
    assert.equal(storyHeadline(day(five, null)), "Wednesday's winners");
  });

  it("names no collector, and shows a card's name when its photo is missing", () => {
    for (const node of [faceOffStoryNode(day(five), new Map()), faceOffPreviewNode(day(five, null), new Map())]) {
      assert.doesNotMatch(renderToStaticMarkup(<>{node}</>), /secret-owner/);
      assert.match(text(node), /Player 3|Player 4/);
    }
    assert.match(text(faceOffStoryNode(day(five), new Map())), /73%/);
  });

  it("draws both at their size, and a preview for a day with nothing in it", async () => {
    const size = async (response: Response) => {
      const bytes = Buffer.from(await response.arrayBuffer());
      return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    };
    assert.deepEqual(await size(await renderFaceOffOg(day(five), "story", "private, no-store")), [1080, 1920]);
    assert.deepEqual(await size(await renderFaceOffOg(day(five, null), "preview", "public")), [1200, 630]);
    assert.deepEqual(await size(await renderFaceOffOg(null, "preview", "public")), [1200, 630]);
  });
});
