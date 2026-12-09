import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TrendingNowStrip } from "@/components/trending-now-strip";
import { TRENDING_MIN_POSTS, type TrendingItem } from "@/lib/social/trending";

const items: TrendingItem[] = Array.from({ length: Math.max(TRENDING_MIN_POSTS, 6) }, (_, i) => ({
  id: `post-${i}`,
  href: `/posts/post-${i}`,
  authorId: `user-${i}`,
  username: `collector${i}`,
  displayName: `Collector ${i}`,
  avatarUrl: `https://store.test/avatars/user-${i}.jpg`,
  accent: "#7c5cff",
  excerpt: "Pickups from the week.",
  player: null,
  score: 10 - i,
  engagements: 5,
}));

describe("trending rail faces", () => {
  it("loads each face lazily, so cards scrolled off to the side cost nothing until they are near", () => {
    const html = renderToStaticMarkup(<TrendingNowStrip items={items} />);
    const faces = html.match(/<img[^>]*>/g) ?? [];
    assert.equal(faces.length, items.length);
    for (const face of faces) {
      assert.match(face, /loading="lazy"/);
      assert.match(face, /decoding="async"/);
      // The box is fixed by the class, so a late photo never moves the row.
      assert.match(face, /class="h-9 w-9 /);
    }
  });
});
