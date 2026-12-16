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
| 4 | A refresh reads the 6-hour sold cache, or asks Trawl | `getSoldComps` (`lib/comps/index.ts`) → `sold_comps_cache` table (`lib/comps/cache.ts`) → `runSoldSearch` (`lib/comps/sold-search.ts`) → `fetchTrawlSold` (`lib/comps/trawl.ts`): last 90 days, 1 call, 2 at most (see Coverage) |
| 5 | Titles are matched to the card and outliers dropped | `filterComps`, `titleMatchesCard` (`lib/comps/match.ts`), `filterPriceOutliers` and `middleFifty` (`lib/comps/stats.ts`) |
| 6 | The median, low, high and count are saved | `card_values` row |
| 7 | Sales you flagged as wrong are hidden | `useCompFlagState` → `/api/comps/flags` |
| 8 | The page decides what to say | `cardPagePrice` / `resolvePriceRead` in `lib/value/price-fallback.ts` |
| 9 | It is drawn | `CardValueView` (`components/card-page/card-value.tsx`), `ValueHead`, `PlotEmpty`, `SimilarAside` (`components/card-page/value-head.tsx`), `LazyCompsList` |

### The "Similar cards" fallback

`attachPriceContext` in `lib/value/price-context.ts` runs when a card has no estimate. It reads other collectors' **public** cards for the same player (year plus or minus one, up to 60), reads their newest saved sold batches, and calls `pickSimilarOffer`. The result travels to the page as `value.similar`. Only the card page shows it, as a small labelled line under an empty value box. Tiles, the profile grid, spotlight, open-to-offers, feed chips and link previews never read it (fix 2).

### Data sources

- **Trawl** is the only source of sold prices (`COMPS_SOURCE=trawl` with a key).
- With no key, `COMPS_SOURCE` falls back to **sample** listings from `lib/comps/sample.ts`. These are made up for local work and are labelled "Sample".
- The outside sold search (`lib/value/ebay-sold.ts`) is only a link. It is never a price source.
- The scanner and Quick Comp use their own code and caches (`lib/scan/scan-sales.ts`, `lib/scan/live-solds.ts`, `lib/scan/comp-lookup.ts`, `lib/quick-comp/lookup.ts`).

## How each part works today

**Parallel matching.** Whole words only, nothing fuzzy. Every word of the card's parallel must be in the sold title. A title that names a different parallel from the product's list is rejected (`titleNamesOtherParallel`, `titleHasDisallowedParallel`). There is no fallback to Base or to another color in the matcher. A base card rejects titles that name a parallel.

**Raw vs graded.** `gradesMatchCard` keeps them apart. A raw card rejects any title with a grading company and grade. A PSA 10 only takes PSA 10 titles.

**How old sales can be.** Trawl is asked for the last 90 days. The saved batch is reused for 6 hours. The card's own batch is used as saved, including a sale older than 90 days. A sale borrowed from another card (an identical public copy merged in, or a similar card) counts only when it sold within the last 90 days, and a borrowed sale with no readable sold date is left out.

**Outliers and junk.** Titles with lot, reprint, custom, "you pick", bundle, set, x2 and similar words are dropped (`TITLE_JUNK`). Serial numbers, autos, relics and qualifiers are checked. Prices under 0.4x or over 2.5x the median are dropped when most sales sit in that band. This price pass runs on every read, fresh or saved, after titles are matched (fix 7).

**What gets shown.** 3 or more sales: the median as "Estimated value". 2 sales: a range. 1 sale: "Last sold". None: "No sales found yet". Tiles and small previews use short forms so they fit at 390px (`shortPriceText`): "Last sold $38.00 on Dec 2" shows as "$38 · Dec 2", "$31.00–$80.00 from 2 sales" as "$31–$80", and "$412.00" as "$412". Real cents stay. The card page, share text and screen readers keep the full wording.

**Caching.** Stored value: about 5 minutes in the browser. Sold list result: 45 minutes. Sold batch: 6 hours. Similar-cards context: 45 minutes.

## Root causes

### Bug 1: a Gold Sandglitter showed Black sales (fixed here)

`similarRelation` treated "same player, set, number, different parallel" as the **closest** kind of similar card (rank 0, ahead of the same parallel in another grade). `resolvePriceRead` then returned that offer when the card had no sales, and the card page drew it as the headline of the value box: "Similar cards: Black · Raw, $16.36–$20.00 from 3 sales". It was labelled, but it sat where the value goes, for a different card.

### Bug 2: the value box and Recent sales disagreed (fixed here)

The value box used the similar-card offer. The list used only the card's own sales, which were empty. Two different sets of sales, one screen.

### Other ways the numbers can drift (not fixed here)

1. **Fixed (fix 2).** Tiles and feed chips put a similar card in the price slot. They now say "No sales yet", the same as the card page.
2. **Fixed (fix 3).** A stale median could outlive its sales: a refresh that found 0 sales kept the old median in `card_values`, so a tile could show a number the card page no longer backed. A real 0-sales answer now clears it.
3. **Fixed (fix 4).** Old vintage versions leaked in: a 1987 Topps base card kept titles for Tiffany, Glossy, O-Pee-Chee and Traded. Those are different cards, and they are now left out.
4. **Fixed (fix 5).** Some real sales were thrown out: a Donruss Optic "Stars" parallel dropped real titles written as "Stars Prizm". They are now kept.
5. **Fixed (fix 6).** Borrowed batches were never re-aged. Similar cards and merged copies could use sales older than 90 days. Those sales are now left out, and a borrowed sale with no sold date is left out too.
6. **Fixed (fix 7).** Saved sales skipped the price-outlier pass when they were matched again, so one wild saved sale could move a price. Saved and borrowed sales now get the same pass as a fresh answer.
7. **Fixed (fix 8).** The scanner sheet and the card page used different filters and caches, so the same card could read differently in each. Both now price a card's sold listings with one matcher, one outlier pass and one list of sales.
8. **Tiles and chips read the stored row**, the page reads the on-screen list. They can differ for up to 45 minutes after a change.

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
| 9 | Strawberry 1987 Topps #460 base, PSA 8 | **Wrong sales kept**: Tiffany, Glossy, O-Pee-Chee, Traded. Fixed in fix 4 |
| 10 | Nacua 2023 Donruss Optic #238 Stars, PSA 10 | **Real sales dropped**: "Stars Prizm" titles. Fixed in fix 5 ("Rated Rookie Stars" was already kept once the product list loads) |

8 of 10 exact. One leak (wrong version counted) and one false "no sales". Note on card 1: the right answer depends on the product's parallel list being loaded. Without it both exact titles were dropped.

## Coverage: sales we never saw

A second, bigger problem than wrong sales: real sales that never reach the matcher. The Philon Gold Sandglitter /50 has plenty of sold listings and the card page showed none.

### Why

The search sent to Trawl was the card written out in full:

`2026-27 Topps Labaron Philon Jr. #277 Sandglitter Gold /50`

The sold search only returns titles that carry **every** search word. So one long search misses any seller who:

- leaves off "Jr." or the first name ("Philon #277"),
- leaves off "#" or "/50", or writes the run as "12/50",
- writes "Sand Glitter" or "Sand-Glitter" as two words,
- writes "2026" for "2026-27", or "Prizm" for "Panini Prizm".

Only page 1 was read (about 50 results), so a busy card could also lose sales behind the first page.

Two matcher rules threw out good titles even when they did come back: "Sand Glitter" was not read as Sandglitter, and for a "Jr." player the last name was taken to be "Jr.", so "Philon Jr. #277" with no first name was dropped.

### What changed

**The search is wide, the matcher stays strict.** The search now uses only the words every seller writes:

`2026 Topps Philon 277 Gold`

- the first year, the set (without "Panini"), the last name (never Jr., Sr., II, III), the card number with no "#",
- the parallel's plain color word when it has one (gold, silver, black, red, blue, green, orange, purple, pink, yellow, white, bronze). A name with no color word is searched as written,
- the grade for a slab ("PSA 10"). No print run.
- A card with no number still searches by the whole name.

`titleMatchesCard` still decides what counts as the exact card. It now reads "Sand Glitter" and "Sand-Glitter" as Sandglitter, and matches "Philon" with or without "Jr." Runs written "12/50", "/50", "#d /50" and "07/50" were already read correctly.

### A typed print run no longer hides sales

Before, when the owner typed the run (/50), a title with no run was dropped. Sellers skip it often. Now a title that names the exact parallel and prints no run counts, but only when the checklist says that parallel is always numbered to the typed run (Gold Sandglitter is always /50). If the same parallel name is printed to more than one run, its run varies, the typed run differs from the checklist, or there is no checklist for the card, the run is still required in the title. A title that prints a different run is always dropped.

### Two real sold titles (Nov 2026)

1. `2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitttter Rookie Card #50/50` — **now kept.** Misspelled parallel, no card number, only the serial.
   - A long parallel word typed with a repeated letter ("Sandglitttter") is read as that word. Short words and color words stay exact.
   - A title with no card number counts only when the whole player name, the set, the year, the parallel and the print run all match, no other card number is in the title, and the checklist prints that parallel in this card's range only. Gold Sandglitter is a base parallel only. Gold Rainbow /50 is also an insert parallel, so it never gets this.
   - "#50/50" is read as a serial, not as card number 50.
   - A title with no card number is dropped when another number in it could be one: a bare 3-digit number ("278") or a checklist code ("RC-19", "81BR-19"). Serials ("12/50"), runs and years are not card numbers.
2. `2026-27 Topps Labaron Philon Jr Gold / 50 RC Rookie SP #277` — **dropped, and that is right.** The rule is: a color word plus the print run names the parallel only when the checklist has exactly one that fits. 2026-27 Topps has **five** Gold /50 base parallels: Gold Rainbow, Gold Sandglitter, Gold Holo Foil, Gold Diamante and Season Tip Off Gold Foil (confirmed by the team against the published odds). There is also a plain Gold /2026, a different card. "Gold /50" could be any of the five, so this $65 sale stays out of the Sandglitter value. A test pins it. The rule does work where there is only one: "Blue /500" counts for Blue Sandglitter /500 (Blue Rainbow is /150).

### Trawl calls per card refresh

| | Before | After |
| --- | --- | --- |
| Normal case | 1 call, 1 page | 1 call, 1 page |
| Most ever | 1 call | 2 calls |

A second call happens only when the first found **fewer than 3 exact sales**, and only in one of three cases (a full page wins over the other two):

1. **The first page came back full** (50 results): the same search again, reading 2 pages.
2. **Nothing matched at all, and the parallel has no color word** (so its name was in the search, like plain "Sandglitter"): one looser search without the parallel name, 1 page.
3. **The checklist says a title can name this parallel with no card number** (Gold Sandglitter): one search without the number, `2026 Topps Philon Gold`, 1 page. This one runs whenever fewer than 3 exact sales were found, so thin numbered parallels like this will usually make 2 calls per refresh.

Never a third call. The second call goes through the same hourly limit as the first, and is skipped if the limit says no. Results are still saved for 6 hours, so a card is searched at most once per 6 hours however many people view it.

Cost notes: a 1-page call with details is 2 Trawl credits, and 0 when it returns nothing (from the note in `lib/scan/live-search.ts`). We have not checked what a 2-page call costs. If Trawl charges per page, case 1 costs more than a normal call. Quick Comp uses the same wider search and still makes exactly 1 call.

### Trade-off to watch

A wider search returns more near misses (other parallels of the same card). The matcher drops them, but they take up room on page 1. That is why a full first page with few exact sales reads a second page.

### Tested titles (Philon Gold Sandglitter /50)

Kept: with and without "#", with and without "Jr.", with no first name, "Sand Glitter", "Sand-Glitter", "SandGlitter", "/50", "12/50", "07/50", "#d /50", "2026" for "2026-27".

Still dropped: Black Sandglitter, Black, plain Sand Glitter, Orange Sand Glitter /25, Gold Rainbow Foil, plain Gold, base, PSA 10 (the card is raw), lots, Topps Chrome, autos, a /25 run, the next card number, last year's card, another player.

### The Philon Blue Foil /150 missed a sale

The card is saved as Blue Foil, numbered /150, raw. The checklist for 2026-27 Topps basketball lists two different blue parallels at /150: Blue Rainbow and Blue Holo Foil. It does not list a parallel named Blue Foil, and it does not list a plain Blue /150. Sellers write the holo card both ways, "Blue Foil" and "Blue Holo Foil".

The sale already on the card is Nov 7, $25, titled "2026-27 Topps Flagship Labaron Philon Jr. #277 Blue Foil RC /150 COLOR MATCH". That title says Blue Foil, so it was kept. A title that says Blue Holo Foil was thrown out, because the extra word Holo was read as a different parallel. That is the missing sale. We do not have the Nov 28 listing's exact words. The wording the old rule dropped, and this rule keeps, is a title like "2026-27 Topps Philon Jr Blue Holo Foil #277 /150".

For a card saved as Blue Foil or as Blue Holo Foil, with the sport saved as basketball:

- Kept: "Blue Foil /150", "Blue Holo Foil /150", "Blue Holo /150", the Nov 7 title with "color match", "#'d 87/150", the year written "2026", "Flagship" left out when Topps is still in the title, and a title that names the parallel and leaves the run off. The checklist prints Blue Holo Foil to /150 only.
- Still dropped: "Blue Rainbow /150", "Blue Rainbow Foil /150", "Blue /150" (that could be either blue), "Royal Blue /150", "Blue Foilboard /150" (one word, so it does not say foil), "Topps Series 1" (read as a different Topps set), Topps Chrome, a slab, a lot, another run, another number, another year, another player. "Blue Foil Board" as two words is kept: it does say foil, and blue plus foil is only the holo card.

"Gold /50" is still dropped for Gold Holo Foil. Five gold parallels share /50. "Gold Foil /50" is still dropped too, because Season Tip Off Gold Foil is also gold and foil at /50. "Purple /250" is still dropped. "Purple Foil /250" is kept for Purple Holo Foil, the same shortening, because Purple Rainbow does not say foil.

2026 Topps baseball also has Blue Holo Foil /150, and Blue Rainbow Foil /150 beside it. "Blue Foil" could be either, so those titles stay out of the baseball card. A card with no sport saved stays out too, because both lists are in that year. Open beats a wrong price.

The search sent out is still `2026 Topps Philon 277 Blue`. No second search was added. A title that leaves out Topps, or the year, or the card number, can pass the matcher if it is already in the results, but the search itself does not return it. "Topps Series 1" does come back, and it is still dropped.

The scan is unchanged. A photo that only shows blue and /150 still asks which one. A Blue Rainbow sale is never this card's price.

### Still open

- Scanner note: the Target exclusive black parallel of 2026-27 Topps sells as "Target BLACK OUT". The checklist has no "Black Out" row yet, so the scanner cannot name it and the matcher only knows "Black" (/75). Add the row from an official source, then a scanner fixture.

- Page 2 on its own: the second-page call reads pages 1 and 2 again, because the only page setting we know Trawl has is "how many pages". Whether Trawl can return page 2 alone is not checked (its docs are not reachable from where this was written). If it can, switch to that so page 1 is not paid for twice.
- The scanner has its own search ladder. It already searches without "#" and "Jr.".
- Other split spellings will turn up ("Foil Board", "Tie Dye"). Add each to the one spelling list in `lib/comps/match.ts` with a test.

## Fixes, biggest trust win first

Rules for all of them: never show another parallel's sales as this card's; similar-card sales are labelled and kept out of the main value; the value box and Recent sales use the same sales; say "No sales found yet" instead of guessing.

1. **Done in this PR.** Another parallel is never a similar card. A similar card is never the card page's value. The value box and Recent sales read one shared result (`cardPagePrice`). A same-parallel card in another grade or year shows as a small labelled line under the empty box.
2. **Done.** Similar cards are out of the price slot on tiles, chips and previews. They show "No sales yet", same as the page. `resolvePriceRead` no longer takes a similar card at all, so no screen can show one as the value. Totals already counted only a card's own sales; a test now pins that.
3. **Done.** A refresh that finds 0 sales clears the stored median, low, high and count and saves "no_sales" (`valueFromRefresh` in `lib/value/refresh-result.ts`). Tiles, chips, previews and the spotlight then say "No sales yet", the same as the card page. A refresh with sales saves as before. A failed lookup (network error, timeout, Trawl down, or the daily budget spent) still keeps the last good value. Sample listings are saved as "sample", never as real sales. No schema change. Tests: `lib/value/zero-sales-refresh.test.ts`.
4. **Done.** The vintage leak is stopped. The title matcher (`titleNamesOtherVersion` in `lib/comps/match.ts`, called from `titleMatchesCard`) drops a title that says Tiffany, Glossy (or Glossy Send-In), O-Pee-Chee (also "O Pee Chee" and "OPC"), Traded (also "Rookies & Traded") or Update when the card's set and parallel don't say so. A card that is one of those keeps only titles that say it. The player's and team names come out first, so a player named Tiffany is not the Tiffany. "Update" counts only beside a set name, a year, "Series" or a "US" card number, so "will update with photos" is not the Update set; this also stops plain Topps from dropping that title. An O-Pee-Chee card now keeps "OPC" and "O Pee Chee" titles. Every price path (card page, refresh, tiles, scanner sheet) goes through this one matcher. No schema change. Tests: `lib/comps/vintage-version.test.ts`.
5. **Done.** Real sales for parallels with everyday-word names are kept when the seller adds the product's finish. On Donruss Optic, "Prizm" and "Holo" beside a named parallel are the finish, not the Prizm set or the Holo parallel, so an Optic Stars keeps "Stars Prizm", "Stars Holo" and "Rated Rookie Stars Prizm", and an Optic Holo keeps "Holo Rated Rookie Prizm". On Optic, "Silver Holo" (or "Holo Silver") is how sellers write the regular Holo, so the Holo keeps it, with or without the product list; "Silver" anywhere else, or on any other parallel, is still dropped. The rule is one list, `PRODUCT_FINISH_WORDS` in `lib/comps/match.ts`, used inside `titleMatchesCard`; Chrome's "Refractor" was already handled. A title that names another color or parallel ("Stars Pink Prizm", "Purple Stars", "Holo Gold /10", "Red Wave", a different print run) is still dropped. A base card is unchanged: a bare "Prizm" or "Holo" still means a parallel there. It only applies when the card's product list is loaded (it is on the card page, refresh and scanner sheet); without the list the matcher stays strict, because it can't tell "Stars" from another parallel's name. Prizm-set parallels (Disco, Mojo, Pulsar, Ice) and Optic Wave and Ice already kept "X Prizm" titles. No schema change. Tests: `lib/comps/finish-words.test.ts`.
6. **Done.** Borrowed sales are limited to 90 days. A sale taken from another collector's saved batch (an identical public copy merged into this card, or a similar card) counts only when its sold date is within 90 days of now, including a sale that is exactly 90 days old. A borrowed sale with no sold date, or a date that cannot be read, is left out. The card's own saved batch is unchanged, so an older sale of this card still counts. A copy that has only old sales adds nothing and does not clear this card's sales. `limitBorrowedBatch` in `lib/value/price-batch.ts` (`BORROWED_SALE_MAX_AGE_DAYS`), called from `readPriceContext` in `lib/value/price-context.ts` for every batch except the card's own. No schema change. Tests: `lib/value/borrowed-sale-age.test.ts`.
7. **Done.** Saved and borrowed sales get the same price-outlier pass as a fresh answer. The pass drops a sale under 0.4x or over 2.5x the median when most sales sit in that band; with 1 sale, or when the band would not hold most of them, every sale stays, as before. It runs after title matching in one place, `sharedCompValue` in `lib/comps/shared-value.ts` (which calls `filterPriceOutliers` in `lib/comps/stats.ts`), and every price read now goes through it: a fresh answer, the card's own saved batch (card page, refresh, tiles), and each borrowed batch (an identical copy or a similar card, through `fallbackSales` in `lib/value/price-batch.ts`). The owner's hidden sales come off after the pass, the same order as the card page. A fresh answer saves its sales, then is priced from those saved rows the same way, so the fresh price and the saved price are always the same. The scanner sheet already used this pass and is unchanged. No schema change. Tests: `lib/comps/saved-sale-outliers.test.ts`, `lib/value/saved-sale-outliers.test.ts`.
8. **Done.** The scanner sheet and the card page count a card's sales the same way. One function, `cardSales` in `lib/comps/card-sales.ts`, takes the raw sold listings and returns the sales that count, with the value, low, high, count and first and last sale dates. It is built on `sharedCompValue` (title match with `titleMatchesCard`, dedupe, then one outlier pass). The scanner still works out which version the card is (groups by parallel, "Which version?", print-run picking, inserts and Sapphire, in `lib/scan/scan-sales.ts`), but once a parallel is picked its sales and price come from `cardSales` (`priceScanGroup` and `cleanCompFor` in `lib/scan/clean-sales.ts`, with the card built the way the card page builds it: grade, run, signed, patch and its product list). The scanner's own outlier guard (4x and a quarter) is gone, and `summarizeSales` in `lib/scan/comp.ts` no longer runs a second pass; the "unclean" flag (just 2 sales more than 10x apart) comes from the shared list. The scanner no longer takes the first cache that answers: Quick Comp's cache, the scan's own live searches and the saved sold titles are one pool (`poolListings`), each sale once by its listing id, or by title, day and price when it has no real id, priced once; collection sales stay the last resort (`lookupScanComp` in `lib/scan/comp-lookup.ts`, `cachedComp` in `lib/scan/live-solds.ts`). No search text changed and no Trawl call was added. Two rules were added to the shared matcher so the scanner's run-picked and "… Border" parallels keep their sales on both screens: a title may leave "Border" out ("Sky Blue /499" is the Sky Blue Border /499) unless another parallel on the card's list reads the same without it at that run (2024 Blue Pattern /150 beside Blue Border /150); and a title that prints the card's exact run counts whatever color it names when the checklist prints no other parallel of the card at that run ("Pink/Red /299" is the 2024 Fuchsia Border /299). On thin cards the scanner can now show fewer sales than before, when sellers skip the year or the set ("Aidan Miller Bowman 1st Paper …", "2023 Optic …", "2023 Illusions …"): that is on purpose, the card page never counted them. Scanner bake-off: 0 wrong. No schema change. Tests: `lib/comps/card-sales.test.ts`, `lib/comps/border-run-match.test.ts`, `lib/scan/shared-price.test.ts`.

   **Follow-up to item 8 (fix 11).** Both screens still use the one matcher; these change it for both.
   - (a) A title that leaves out the year or the set, but not both, counts again ("Puka Nacua 2023 Optic Rated Rookie Stars #238 PSA 10", "Aidan Miller Bowman 1st Paper Pink/Red #'d 232/299 BP-27"). Only when the title prints the card's own number, and the player, grade, parallel and run all pass as before. A title missing both, a title with no card number, and a card saved with no number still need the year and the set. A year-less title that prints another year ("2021", "'21", or "2023-24" on a 2022-23 card) is that year's card. A set-less title is checked for other sets without the finish-word allowance ("2023 Prizm … Stars" is not an Optic Stars), and a near spelling of the set ("Fleers") keeps it out. `yearOrSetMaySkip` and `titleNamesOtherYear` in `lib/comps/match.ts`. While here: "#'d 232/299" now reads as copy 232 of /299, not a /232 run.
   - (b) A title may leave "Border" out only when the card's product list was found and read for rivals (`borderListChecked`, set by `withProductList`). With no list, "Blue /150" never counts for a Blue Border /150.
   - (c) The "only parallel at its run" rule never applies to a /1 (`runIsUnique` in `lib/comps/known-run.ts`, and the scanner's run-picked flag): a 1/1 title that names another color is another card.
   - (d) The grade reader reads PSA's label wording, "PSA GEM MT 10", "PSA Gem Mint 10" and "PSA GEM-MT 10", as PSA 10. Every other grader reads as before. A raw card still rejects all of these.
   - (e) A refresh that ends with 0 sales logs one counts-only line, `card_refresh_empty`: the card id, how many listings the match ran on, how many matched, and whether they came from the cache. No titles. The 6-hour empty-answer cache window is unchanged.
   - (f) On the scanner, the picked version's chip count is now the count its price stands on (`groupCounts` in `lib/scan/live-solds.ts`). Unpicked versions still show the scanner's grouping count.
   Scanner bake-off: 0 wrong. No schema change. Tests: `lib/comps/year-set-skip.test.ts`, `lib/comps/grade-wording.test.ts`, `lib/scan/shared-price.test.ts`, `lib/value/refresh-queue.test.ts`.
9. **Done.** The "set" junk word is narrowed. Only "complete set", "team set" and "set of" (any case, whole phrases) mark a title as a lot or a set, so "2023 Prizm #12 base set PSA 10" is kept. "base set" on its own no longer drops a title. The list is `TITLE_JUNK` in `lib/comps/match.ts`, used by `titleLooksExcluded` on every price path, the scanner sheet included. Scanner bake-off: 0 wrong. No schema change. Tests: `lib/comps/set-junk-word.test.ts`.
10. **Done.** Every value says how many sales it stands on and when they sold, so people can judge it themselves. The card page (yours and the public one) and the scanner sheet show the full line: "5 sales, Sep 12 to Dec 1"; "1 sale, Dec 1"; "3 sales, Dec 1" when every sale was that day; "Nov 30, 2025 to Dec 1" when the sales cross a year. A sale with no sold date is counted, and the dates come from the dated ones only; with none dated it is just "4 sales". No sales keeps the no-sales words, with no count. Collection tiles, profile tiles, the profile spotlight, feed post tiles, quoted posts and pickup tiles show the short form, "5 sales", because the stored `card_values` row keeps the count but no dates. The count always comes from the sales the price was worked out from (after title matching, the 90-day limit on borrowed sales and the outlier pass): `priceReadSpan` in `lib/value/price-fallback.ts` reads the same list as `resolvePriceRead`, and the scanner keeps the oldest and newest day of all its priced sales (`firstSoldAt`, `lastSoldAt` from `summarizeSales` in `lib/scan/comp.ts`), not just the 10 it lists. The words are in `lib/value/sale-span.ts`. Not changed: share images, link previews, DM card previews and the public catalog (it reads a card's own estimated value, not sold sales). No schema change. Tests: `lib/value/sale-span.test.ts`, `lib/scan/sale-span-line.test.ts`.
11. **Done.** Sample data fails closed in production. With no `COMPS_SOURCE` and `NODE_ENV` or `VERCEL_ENV` set to production, the source is "none" (`compsSourceFor` in `lib/comps/index.ts`): the card page and Quick Comp get the normal no-sales answer, never sample listings, with no Trawl call, and the server logs one warning. A refresh in that state does not save, so a missing setting never wipes a stored price. The scanner sheet already needed "trawl" and is unchanged. Local dev and tests still get labelled sample listings. A set value ("trawl", "sample", "off") is used as before. No schema change. Tests: `lib/comps/sample-fail-closed.test.ts`.

## Why a scan can show last sales from a month ago

The card page refreshes a sold batch after 6 hours. The scan sheet did not.

On a scan the sheet looks at two saved batches before it asks for new sold prices: Quick Comp's shared cache for that exact card, and sold listings already saved for the player (`sold_comps_cache`). If either batch had a sale of this card, the sheet showed it and stopped. It did not look at when the batch was fetched. A card looked up on Nov 7 still showed that day's sale on Dec 15, with "updated" set to the day the batch was saved (or, for saved listings with no fetch time, the newest sale's day). Nothing in the nightly refresh covers a card that is not in a collection yet, so a first scan never got a newer look.

The 6-hour window was already the rule for a live search (the same search is shared, then fetched again). The scan's first step ignored it. Quick Comp's reader is also written to refuse when the entry is missing, so once the 6 hours pass the refresh throws and the old entry can stay. That is why a batch could sit there for a month.

The scan now treats a dated batch older than 6 hours as a miss and runs the live search, which already refreshes on its own 6-hour cache. A batch inside 6 hours is still shown with no new search. No schema change, no cron change, no new kind of search. Tests: `lib/scan/live-solds.test.ts`.

The shared cache now refreshes on its own once those 6 hours are up. Its cache-only read used to refuse a missing entry by throwing. When the window had passed, that throw made the refresh fail, and the old sales stayed in place for the next lookup. An entry past the window is a miss: the next lookup runs the usual search, under the same caps, and the new sales replace the old. A missing entry is a miss. A lookup inside the window still shows the saved sales and does not search. A cap still shows the same cap message, and the old sales are not shown as the current price. No schema change and no new search. Tests: `lib/quick-comp/refresh.test.ts`.

The "updated" line on that sheet is when those sales were last checked, not the day of the newest sale. A saved batch fetched today whose newest sale is weeks earlier says it was updated today. Quick Comp's cache uses the time that entry was stored. A live search uses the time it ran, including when another parallel reads that search back. The days the cards sold stay on their own line ("3 sales, Nov 1 to Nov 11"). A batch with no check time, including a collection copy, shows no "updated" date. Nothing is invented. No schema change. Tests: `lib/scan/updated-label.test.ts`.

## Questions for the team

- Answered: for fix 2, tiles show "No sales yet" for a card with no sales.
- Should a same-parallel card one year away still count as similar? It is kept for now, labelled with its year.
