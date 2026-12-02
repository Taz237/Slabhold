# Layout shift proof

Before and after for each fix in this PR. Every clip is the app at 390px wide, dark mode, on local accounts (data kept in the test browser only; no Supabase).

"Before" is `main`. "After" is this branch. The dashed red line in the stills marks the top of the content that used to jump, with its position in pixels.

## 1. Home: the feed jumped up when nothing was trending

The Trending rail held 176px while it loaded, then closed up when the answer was "nothing trending", pulling the whole feed up.

| | Before | After |
|---|---|---|
| A device that has opened Home before | `1-feed-return-visit-before.webm` (feed moves 176px, CLS 0.1675) | `1-feed-return-visit-after.webm` (feed moves 0px, CLS 0) |
| Stills | `1-feed-return-visit-before-1-waiting.png`, `…-2-settled.png` | `1-feed-return-visit-after-1-waiting.png`, `…-2-settled.png` |
| A device's first ever visit | `1-feed-first-visit-before.webm` (176px) | `1-feed-first-visit-after.webm` (still 176px, once: see the PR's open question) |

## 2. A post: "Search recent sales" pushed the like row down

The link under the card appeared only after the price answer came in, 18px late.

- `2-post-sold-line-before.webm` (Slow 3G, CLS 0.005) and `2-post-sold-line-after.webm` (CLS 0).
- `2-post-sold-line-before-settled.png` and `2-post-sold-line-after-settled.png`: the finished screen is the same in both.

## 3. Collection: "Couldn't load values. Retry" pushed the chart and cards down

- `3-collection-values-failed-before.webm` (Slow 3G, CLS 0.0214; chart ends at 240px) and `3-collection-values-failed-after.webm` (CLS 0; chart stays at 212px).
- `3-collection-values-failed-before-settled.png` and `3-collection-values-failed-after-settled.png`.

## 4. Reply bar: the photo and GIF buttons slid left on the first letter

- `4-reply-bar-typing-before.webm` (GIF button moves 28px) and `4-reply-bar-typing-after.webm` (0px).
- `4-reply-bar-typing-before-1-empty.png`, `…-2-typing.png`, and the same two for after.

## CLS per page

Measured with a `PerformanceObserver` for `layout-shift`, on `npm run dev`, network throttled to Slow 3G, cache disabled. Lower is better; under 0.1 is "good".

| Page | 390px before | 390px after | 1280px before | 1280px after |
|---|---|---|---|---|
| /welcome (logged out) | 0 | 0 | 0 | 0 |
| /login | 0 | 0 | 0 | 0 |
| /signup | 0 | 0 | 0 | 0 |
| Post page (logged out) | 0.0051 | 0 | 0.0004 | 0 |
| Profile page (logged out) | 0 | 0 | 0 | 0 |
| Feed, For You: first ever visit on a device | 0.1675 | 0.1675 | 0.0436 | 0.0436 |
| Feed, For You: any later visit | 0.1675 | 0 | 0.0436 | 0 |
| Post with replies | 0.005 | 0 | 0.0004 | 0 |
| Your profile | 0.0004 | 0.0004 | 0.0001 | 0.0001 |
| Someone else’s profile | 0 | 0 | 0 | 0 |
| Collection | 0.0214 | 0 | 0.0113 | 0 |
| Notifications | 0 | 0 | 0 | 0 |
| Search | 0 | 0 | 0 | 0 |
| Post composer | 0 | 0 | 0 | 0 |

With slow-loading photos (avatars, covers, card photos, a post photo):

| Page | 390px before | 390px after | 1280px before | 1280px after |
|---|---|---|---|---|
| Post page (logged out) | 0.0051 | 0 | 0.0004 | 0 |
| Profile page (logged out) | 0 | 0 | 0 | 0 |
| Feed, For You | 0.1675 | 0.1675 | 0.0436 | 0.0436 |
| Post with replies | 0.005 | 0 | 0.0004 | 0 |
| Your profile | 0.0004 | 0.0004 | 0.0001 | 0.0001 |
| Someone else’s profile | 0 | 0 | 0 | 0 |
| Collection | 0.0214 | 0 | 0.0113 | 0 |
| Notifications | 0 | 0 | 0 | 0 |
| Search | 0 | 0 | 0 | 0 |

After each interaction (all shifts, including the ones a tap or key press causes on purpose):

| Interaction | 390px before | 390px after | 1280px before | 1280px after |
|---|---|---|---|---|
| Like a post | 0 | 0 | 0 | 0 |
| Unlike it | 0 | 0 | 0 | 0 |
| Switch to Following | 0 | 0 | 0 | 0 |
| Switch back to For You | 0 | 0 | 0 | 0 |
| Open a profile | 0 | 0 | 0 | 0 |
| Back to the feed | 0 | 0 | 0 | 0 |
| Open a post and its replies | 0 | 0 | 0 | 0 |
| Like on the post page | 0 | 0 | 0 | 0 |
| Type a reply (5 lines) | 0.0135 | 0.0126 | 0.0013 | 0.0012 |
| Type a post | 0.0003 | 0.0003 | 0.0001 | 0.0001 |

Typing a reply still scores a little because the reply box grows a line at a time as you type, and the avatar steps aside on the first letter at 390px. Both are on purpose and were left alone.
