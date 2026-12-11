# Pricing deep dive: how Slabhold finds prices and recent sales

Written December 2026. Plain-English notes on how a saved card turns into a value and a list of recent sold prices, what went wrong on the Philon Gold Sandglitter, and what to fix next, in order.

## The short version

- The matcher that picks sales for a card is strict. It did **not** confuse Gold Sandglitter with Black.
- The Black range came from a separate fallback called "Similar cards". When a card had no sales of its own, the value box borrowed another collector's public card (same player, set and number, **any** parallel) and showed that card's price range in the value slot.
- The Recent sales list never used that fallback. It only lists the card's own sales. So the value box showed a Black range and the list said "No sales to show".
- Fixed in this PR: another parallel is never offered as similar, a similar card is never the value, and both boxes on the card page now read from one shared result.

## The path, from a saved card to what you see

A saved card has a player, year, set, number, parallel and a grade (or raw).

### On the card page (your card and the public card)

| Step | What happens | Where |
| --- | --- | --- |
| 1 | The page asks for the stored value | `components/card-detail.tsx`, `components/public-card-view.tsx` → `useCardValue` in `lib/value/use-card-values.ts` → `GET /api/card-values` |
| 2 | The page asks for the sold list | `useSoldComps` in `lib/comps/use-sold-comps.ts` → `GET /api/comps/sold` |
| 3 | The server answers from a 45-minute page cache, or refreshes | `respondSoldComps` (`lib/comps/sold-response.ts`) → `loadCachedCardRefresh` (`lib/value/card-market.ts`) → `refreshCardValue` (`lib/value/getCardValue.ts`) |
| 4 | A refresh reads the 6-hour sold cache, or asks Trawl | `getSoldComps` (`lib/comps/index.ts`) → `sold_comps_cache` table (`lib/comps/cache.ts`) → `fetchTrawlSold` (`lib/comps/trawl.ts`): last 90 days, one page |
| 5 | Titles are matched to the card and outliers dropped | `filterComps`, `titleMatchesCard` (`lib/comps/match.ts`), `filterPriceOutliers` and `middleFifty` (`lib/comps/stats.ts`) |
| 6 | The median, low, high and count are saved | `card_values` row |
| 7 | Sales you flagged as wrong are hidden | `useCompFlagState` → `/api/comps/flags` |
| 8 | The page decides what to say | `cardPagePrice` / `resolvePriceRead` in `lib/value/price-fallback.ts` |
| 9 | It is drawn | `CardValueView` (`components/card-page/card-value.tsx`), `ValueHead`, `PlotEmpty`, `SimilarAside` (`components/card-page/value-head.tsx`), `LazyCompsList` |

### The "Similar cards" fallback

`attachPriceContext` in `lib/value/price-context.ts` runs when a card has no estimate. It reads other collectors' **public** cards for the same player (year plus or minus one, up to 60), reads their newest saved sold batches, and calls `pickSimilarOffer`. The result travels to the page as `value.similar`. It is also used on collection tiles, the profile grid, spotlight, open-to-offers, feed chips and link previews.

### Data sources

- **Trawl** is the only source of sold prices (`COMPS_SOURCE=trawl` with a key).
- With no key, `COMPS_SOURCE` falls back to **sample** listings from `lib/comps/sample.ts`. These are made up for local work and are labelled "Sample".
- The outside sold search (`lib/value/ebay-sold.ts`) is only a link. It is never a price source.
- The scanner and Quick Comp use their own code and caches (`lib/scan/scan-sales.ts`, `lib/scan/live-solds.ts`, `lib/scan/comp-lookup.ts`, `lib/quick-comp/lookup.ts`).

## How each part works today

**Parallel matching.** Whole words only, nothing fuzzy. Every word of the card's parallel must be in the sold title. A title that names a different parallel from the product's list is rejected (`titleNamesOtherParallel`, `titleHasDisallowedParallel`). There is no fallback to Base or to another color in the matcher. A base card rejects titles that name a parallel.

**Raw vs graded.** `gradesMatchCard` keeps them apart. A raw card rejects any title with a grading company and grade. A PSA 10 only takes PSA 10 titles.

**How old sales can be.** Trawl is asked for the last 90 days. The saved batch is reused for 6 hours. But the similar-cards fallback and the "other copies of this card" merge read the newest saved batch **with no age limit**, so those can be older than 90 days.

**Outliers and junk.** Titles with lot, reprint, custom, "you pick", bundle, set, x2 and similar words are dropped (`TITLE_JUNK`). Serial numbers, autos, relics and qualifiers are checked. Prices under 0.4x or over 2.5x the median are dropped when most sales sit in that band. This price pass only runs on a fresh Trawl answer, not when saved sales are matched again.

**What gets shown.** 3 or more sales: the median as "Estimated value". 2 sales: a range. 1 sale: "Last sold". None: "No sales found yet".

**Caching.** Stored value: about 5 minutes in the browser. Sold list result: 45 minutes. Sold batch: 6 hours. Similar-cards context: 45 minutes.

## Root causes

### Bug 1: a Gold Sandglitter showed Black sales (fixed here)

`similarRelation` treated "same player, set, number, different parallel" as the **closest** kind of similar card (rank 0, ahead of the same parallel in another grade). `resolvePriceRead` then returned that offer when the card had no sales, and the card page drew it as the headline of the value box: "Similar cards: Black · Raw, $16.36–$20.00 from 3 sales". It was labelled, but it sat where the value goes, for a different card.

### Bug 2: the value box and Recent sales disagreed (fixed here)

The value box used the similar-card offer. The list used only the card's own sales, which were empty. Two different sets of sales, one screen.

### Other ways the numbers can drift (not fixed here)

1. **Tiles and feed chips still put a similar card in the price slot.** After this PR it can only be the same parallel in another grade or year, but it still sits where a price goes.
2. **A stale median can outlive its sales.** When a refresh finds 0 sales, the `card_values` row can keep the old median, so a tile may show a number the card page no longer backs.
3. **Old vintage versions leak in.** A 1987 Topps base card kept titles for Tiffany, Glossy, O-Pee-Chee and Traded. Those are different cards.
4. **Some real sales are thrown out.** A Donruss Optic "Stars" parallel dropped real titles written as "Stars Prizm" and "Rated Rookie Stars". That reads as "no sales" when there are some.
5. **Borrowed batches are never re-aged.** Similar cards and merged copies can use sales older than 90 days.
6. **No price-outlier pass on saved sales** when they are matched again.
7. **The scanner sheet and the card page use different filters and caches**, so the same card can read differently in each.
8. **The bare word "set" rejects a title**, which can drop real sales ("from the base set").
9. **Tiles and chips read the stored row**, the page reads the on-screen list. They can differ for up to 45 minutes after a change.
10. **Sample data is the default** when the Trawl setting is missing. It is labelled, but a wrong setting would show made-up listings.

## The 10-card check

Trawl calls cost money, so this was done offline: ten card identities from the scan fixtures, each run through the real matcher with a hand-typed set of realistic sold titles (the right card, near misses, lots, wrong grades).

| # | Card | Result |
| --- | --- | --- |
| 1 | 2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter /50, raw | Correct. Kept "Sandglitter Gold /50" and "Gold Sandglitter 12/50". Dropped Black, Sandglitter Black, plain Sandglitter, Gold Rainbow Foil, base, PSA 10 and a lot |
| 2 | Peterson #257 base, raw | Correct |
| 3 | Dart Prizm #332 base, raw | Correct |
| 4 | Dart Prizm #332 Silver, PSA 10 | Correct |
| 5 | Jordan 1986 Fleer #57, PSA 8 | Correct |
| 6 | Herbert 2020 Prizm #325 Silver, raw | Correct |
| 7 | Miller Bowman Chrome BCP-27 Fuchsia /299, raw | Correct |
| 8 | Burrow Contenders #103 auto, PSA 8 | Correct |
| 9 | Strawberry 1987 Topps #460 base, PSA 8 | **Wrong sales kept**: Tiffany, Glossy, O-Pee-Chee, Traded |
| 10 | Nacua 2023 Donruss Optic #238 Stars, PSA 10 | **Real sales dropped**: "Stars Prizm" and "Rated Rookie Stars" titles |

8 of 10 exact. One leak (wrong version counted) and one false "no sales". Note on card 1: the right answer depends on the product's parallel list being loaded. Without it both exact titles were dropped.

## Fixes, biggest trust win first

Rules for all of them: never show another parallel's sales as this card's; similar-card sales are labelled and kept out of the main value; the value box and Recent sales use the same sales; say "No sales found yet" instead of guessing.

1. **Done in this PR.** Another parallel is never a similar card. A similar card is never the card page's value. The value box and Recent sales read one shared result (`cardPagePrice`). A same-parallel card in another grade or year shows as a small labelled line under the empty box.
2. **Move similar cards out of the price slot on tiles, chips and previews.** Show "No sales yet" there, same as the page.
3. **Clear the stored median when a refresh finds 0 sales**, so tiles and the page agree. May need a look at the `card_values` write. No schema change expected.
4. **Stop the vintage leak.** Reject Tiffany, Glossy, O-Pee-Chee, Traded and Update titles unless the card is that version. Open beats wrong.
5. **Stop dropping real sales for parallels with common word names** (Stars, Holo, and so on) when the title's extra word is just the product's finish.
6. **Age-limit borrowed batches to 90 days** for similar cards and merged copies.
7. **Run the price-outlier pass on saved sales too.**
8. **One matcher and one cache for the scanner sheet and the card page.** Bigger job. Do it after 2 to 7.
9. **Narrow the "set" junk word** to "complete set", "team set" and "set of".
10. **Show the date range and count beside every value** ("5 sales, Sep 12 to Dec 1"), so people can judge it themselves.
11. **Fail closed on sample data in production**: if the Trawl setting is missing, show "No sales found yet", never sample listings.

## Questions for the team

- For fix 2, should tiles show nothing at all for a card with no sales, or "No sales yet"?
- Should a same-parallel card one year away still count as similar? It is kept for now, labelled with its year.
