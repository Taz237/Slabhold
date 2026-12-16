# Scanner and Quick Comp audit

Written Nov 16, 2026. Goal: name the exact card (player, year, set, card #, parallel, print run, grade) every time, or show the closest matches and let the collector pick. Open beats wrong.

This PR ships fix C (Quick Comp version picker and stricter sold matching). The rest is the ranked plan in section 7.

## Short version

- **The scanner reads text only.** Apple Vision on the phone reads the words on the card or the slab label. Nothing looks at the picture itself, so an unnumbered parallel that prints no word (Refractor, X-Fractor, Silver) looks the same as Base on a raw card.
- **Slabs depend on one small label line.** If the variety line ("X-FRACTOR") reads, we get it right. If it doesn't, the slab is saved as **Base, marked sure**, with only a "Base" chip to pick. This is the Jaxson Dart miss.
- **Quick Comp had no way to pick a parallel**, and its Base filter didn't know most Chrome parallel words. X-Fractor, Sepia, Aqua, Raywave, Superfractor and more were priced as Base. Fixed here.
- **Checklist data is thin where the misses are.** We have nothing for Topps Chrome Football, and no parallel list for college/NIL Prizm.
- The bake-off stays at **0 wrong** before and after.

## Dec 16, 2026

A card with no player name still keeps a year and a set that were printed in full, and Bowman U Chrome when the school rule already decided it. The player and the card number stay open. Grouping of all 99 opens: `docs/scanner-opens-dec16.md`.

All, with the checklist: **1701 right, 99 open, 0 wrong** to **1707 right, 93 open, 0 wrong**. All, no checklist: **1641 right, 159 open, 0 wrong** to **1647 right, 153 open, 0 wrong**. Wrong stayed 0 on every line.

## 1. The pipeline, end to end

| Step | What happens | Where |
| --- | --- | --- |
| Capture | Native iOS camera. Tap to take, never on its own. A raw card with no card # on the front asks for the back. Slabs never ask for the back. No web reader. | `ios-app/ios/App/App/CardScannerViewController.swift` |
| Reading | Apple Vision text on the phone. Also: straightening, a bigger re-read of the label strip, serial re-reads, the cert barcode, and the average color of the border (raw cards only). | `CardTextReader.swift` |
| Slab or raw | A tall narrow rectangle is a slab. The label is parsed for grader, grade, cert, year, set, card #, player, serial and "variety" (the leftover words). | `lib/scan/session.ts`, `lib/scan/slab-label.ts` |
| Identify | The printed text wins. The checklist and sold titles only fill fields that are still open. Top 3 candidates are kept. A picture-match answer is checked the same way before it is kept (`lib/scan/picture-step.ts`). | `lib/scan/match.ts` (`rankScanMatches`) |
| Holiday H# / HC# | Topps Holiday paper is H48 and chrome is HC48. Chrome (the set says Chrome, a refractor or a colour the paper card's list doesn't have, or a serial the paper card can't have) picks HC#. Nothing chrome-like keeps H#. Anything in between offers both and picks neither. Other letter prefixes are left alone. | `lib/scan/holiday-number.ts` |
| Checklist lookup | 400 bundled checklist files, one per product and year. Parallel lists come from two JSON files, else a short per-set family list. | `lib/cards/data/`, `lib/cards/checklist-load.ts`, `lib/cards/product-data.ts`, `lib/cards/parallels.ts` |
| Parallel | Slab: the label's variety words matched to the set's list. Raw: an insert name, the only parallel at the read print run, a printed color word, then the majority of sold titles (numbered, auto or subset cards only). | `lib/scan/match.ts` (`pickParallel`) |
| Live solds | After the first answer, sold titles re-rank and can name a parallel only when it is still open. | `lib/scan/live-solds.ts` |
| Confirm | Top match, a strip of parallel chips with color dots, up to 2 "Or one of these". | `components/scan/confirm-sheet.tsx` |
| Quick Comp | One sold search per card, version and grade. Titles are filtered by player, year, set, card #, parallel, print run and grade, then price outliers are dropped. | `lib/quick-comp/lookup.ts`, `lib/comps/match.ts` |

A picture match can name the player, year, set and card # before the text pipeline runs. It does not name the parallel, and there is no cert lookup. The scanner flag (`NEXT_PUBLIC_SCANNER`) stays on.

## 2. Bake-off results and what each open is

| Set | Before | After |
| --- | --- | --- |
| Bake-off, all fixtures | 1020 right, 96 open, **0 wrong** | same |
| Bake-off, with the checklist | 1045 right, 71 open, **0 wrong** | same |
| Bake-off, with live solds | 161 right, 1 open, **0 wrong** | same |
| Hard cards, the scan alone | 410 right, 40 open, **0 wrong** (75 cards) | 416 right, 40 open, **0 wrong** (76 cards) |
| Hard cards, with sold titles | 416 right, 34 open, **0 wrong** (75 cards) | 422 right, 34 open, **0 wrong** (76 cards) |

The scanner's own results don't move in this PR: the change is in Quick Comp's sold matching. The extra card is the Dart slab (hc-076).

Why the opens are open (hard cards, with sold titles, 34 fields):

| Field | Open | Step that stops | Why |
| --- | --- | --- | --- |
| Parallel | 19 | Parallel detection | An unnumbered parallel that prints no word (Silver, X-Fractor, Sepia, Snakeskin, Tiger Stripe, Holo Foil, image variations). Text can't see it, and we don't let sold titles flip an unnumbered card. Or a numbered one where two parallels share the run (Orange Pulsar and Purple Pulsar are both /175). |
| Print run | 7 | Reading | The serial stamp didn't read (foil, glare), so there is no run to match. |
| Set | 5 | Checklist | 2025-26 Bowman U Best (4 cards) and Topps Resurgence (1): the card prints a logo, not the set name, and we have no checklist to name it. |
| Card # | 2 | Reading | Insert codes (SS-18, C-43) that didn't read off the back. |
| Year | 1 | Reading | Topps Resurgence prints only a © year. |

The real misses:

- **Jaxson Dart 2025 Topps Chrome #306 X-Fractor PSA 10, shown as "#306 Base".** Two separate failures.
  1. *Scanner.* When the label's variety line reads, we get X-Fractor (hc-076, right). When that line is missed, the slab becomes Base, marked sure. A base PSA label prints no variety line, so text alone can't tell "no line" from "line not read". Fix B.
  2. *Quick Comp.* Base PSA 10 kept X-Fractor sales, because "X-Fractor", "Xfractor" and "X Fractor" were not in the parallel word list. The photo is picked from the kept sales, so it was an X-Fractor slab. **Fixed in this PR.**
- **LaBaron Philon 2025-26 Prizm #103 Orange Pulsar /175** (hc-001). Raw scan: right on everything, parallel open until sold titles name it (Orange Pulsar and Purple Pulsar share /175). Found while auditing: as a **slab** whose label reads "ORANGE PULSAR PRIZM" with the year read as 2025, we answer "Orange", marked sure, because the list we fall back to has Orange but no Orange Pulsar. That is a wrong answer waiting to happen. Fix A.

## 3. How we tell parallels apart today

| Signal | Used? | Notes |
| --- | --- | --- |
| Slab label variety line | Yes | Works for full words. No abbreviation map ("REF.", "GLD REF", "SLV"). "XFRACTOR" as one word isn't matched to the list. A partial match is marked sure ("Orange Pulsar" becomes "Orange"). No words read means Base, sure. |
| Serial number (/175) | Yes | Names the parallel only when exactly one parallel in the checklist has that run for that card. |
| Border color | Barely | An average of the border, raw cards only, used only to break a tie between sold-title colors. Never on slabs. |
| Checklist parallel list | Yes | Only for products we have. Most Topps rows have no print runs loaded. |
| Sold titles | Yes, limited | Can name a parallel for numbered, auto or subset cards. Never flips an unnumbered card, and never on a slab. |
| The picture (refractor shine, pattern) | No | Nothing looks at the image. |

A card with no version list (and sales that name no version) never blocks Add on the scan sheet: it says we don't have the set's versions yet and offers "Type the version". Added in one tap, it saves as "Parallel (not sure)" with its print run as read, and shows no price until its version is named.

## 4. Checklists: what's missing

Checklists are bundled files (400). Parallels are in `topps-parallels.json` (10 products) and `panini-parallels.json` (33 products), each row a name and a print run.

| Line | 2023 | 2024 | 2025 | 2026 |
| --- | --- | --- | --- | --- |
| Topps Chrome Baseball | cards + runs | cards, names only | cards, names only | missing |
| **Topps Chrome Football** | missing | missing | **missing** | missing |
| Topps Chrome Basketball | missing | names only | cards, names only | missing |
| Topps flagship | cards | missing | Update names only | Series 1 cards |
| Bowman / Bowman Chrome | cards | cards (+runs for Bowman) | cards, names only | missing |
| Bowman U Chrome (NIL) | cards | cards | cards (football) | missing |
| Prizm Football | cards | cards + runs | cards + runs | missing |
| Prizm Basketball | runs only | cards + runs | cards + runs | missing |
| **Prizm Draft Picks / Prizm NIL** | cards, no parallels | missing | **missing** | missing |
| Select, Donruss Optic | runs, no cards | runs, no cards | runs (football), no cards | missing |
| Mosaic, Donruss | football cards + runs | runs, no cards | runs (football), no cards | missing |
| Upper Deck Hockey | missing | cards | cards | missing |
| Finest, Topps Now, Cosmic Chrome, Stadium Club | Finest cards only | missing | missing | missing |

Biggest gaps:

1. **Topps Chrome Football has nothing**, so the Dart card leans on a generic Chrome list.
2. **Print runs for most Topps and Bowman parallels aren't loaded.** 24 files in `scripts/checklist-csv/*.parallels.json` already have them (2025 Topps Chrome Baseball: 164 of 173 numbered) but the app doesn't read them. No new data needed, just loading.
3. **College/NIL Prizm has no parallel list**, so a Philon slab falls back to the wrong list.
4. Nothing marks which unnumbered parallels look like Base. An empty print run means both "unnumbered" and "we don't know".

## 5. Comps: every way sales got mixed

A sold listing is matched by its title: player, year, set, card #, then a parallel word check, a print run check and a grade check.

Ways a **Base comp pulled a parallel sale** (before this PR):

| # | Leak | Status |
| --- | --- | --- |
| 1 | "X-Fractor", "Xfractor", "X Fractor" weren't parallel words | Fixed |
| 2 | Chrome words missing from the list: Prism, Sepia, Aqua, Yellow, Teal, Bronze, Magenta, Fuchsia, Atomic, Speckle, Raywave, Lava, Mini Diamond, Geometric, Negative, Superfractor, Logofractor, Sapphire | Fixed |
| 3 | Panini words missing: Fast Break, Reactive, Stained Glass, Shock, Elephant, Tri-Color, Genesis | Fixed |
| 4 | Quick Comp had no version picker, so a typed card was always Base | Fixed |
| 5 | A parallel the seller didn't name (an X-Fractor listed as just "#306 PSA 10") | Can't be fixed from titles. The outlier filter catches some. See option 3 in section 7. |
| 6 | A parallel word we still don't know (new products each year) | Open. Fix E loads each set's real list into the filter. |

Ways a **parallel comp lost or mixed sales**:

| # | Problem | Status |
| --- | --- | --- |
| 7 | "#306 X-Fractor" was read as a "306 x" lot and thrown out, so an X-Fractor card lost most of its real sales | Fixed |
| 8 | Refractor kept "Prism Refractor" sales | Fixed |
| 9 | "Gold" didn't keep "Gold Refractor" titles, and "Gold Refractor" didn't keep "Gold" | Fixed |
| 10 | A Red card kept a base title that only said "Red Sox"; a Green card kept "Green Bay" | Fixed |
| 11 | Base dropped every "Green Bay", "Red Sox", "White Sox", "Blue Jays", "Red Wings", "Blue Jackets" title (fewer comps, not wrong ones) | Fixed |
| 12 | Quick Comp never sent a print run, so a numbered pick (/175) matched nothing | Fixed |

Grades:

| # | Case | Status |
| --- | --- | --- |
| 13 | PSA 10 keeps only sales whose grader and grade both match. Raw drops anything with a grader, "graded", "slab" or "Gem Mint". | Already right |
| 14 | A graded sale whose title and details both leave the grade out is dropped (fewer comps) | Fine: open beats wrong |
| 15 | Half grades and qualifiers (PSA 9 OC) are matched as their own grade | Already right |
| 16 | A seller's wrong title (says PSA 10, slab is a 9) | Can't be fixed from titles |

## 6. Card Ladder Pro and CollX, from public info

We couldn't test either app here. This is from their store pages and reviews, so treat it as claims.

| | Card Ladder Pro | CollX | Slabhold today |
| --- | --- | --- | --- |
| Exact parallel selection | Sales are filed under one exact card and parallel, so you pick the parallel and see only its sales | Picture match, then you fix the variation by hand. Reviews say parallels are the weak spot. | Scanner: label words, print run, sold titles. Quick Comp: **version picker, new in this PR.** |
| Cert lookup | Add a slab by cert number (PSA, SGC, CGC listed on its store page) | Not found | Cert is read off the barcode but never looked up |
| Population data | Yes, in Pro | Not found | None |
| Sales filtering | All-time sales across marketplaces, by grade | Values with the sales not shown (a common complaint) | Recent sold prices via Trawl, 90 days, shown sale by sale, filtered by version and grade |
| Price | $19.99/month or $199.99/year | Pro $10/month | No paywall |

What they do that we don't: a card database where every parallel is its own record, cert lookup, population counts, and (CollX) matching on the picture. What we do that they don't: show every sale behind the number, and leave a field open when we aren't sure.

## 7. Ranked plan

Ranked by how many real scans each fixes against the work it takes.

| Rank | Fix | Fixes | Effort | Needs |
| --- | --- | --- | --- | --- |
| 1 | **C. Quick Comp version picker and stricter sold matching** | Every Base comp that mixed in a parallel; every parallel comp | Small | **This PR.** Web only |
| 2 | **B. Never silently Base.** When a slab or raw card is in a set with look-alike unnumbered parallels and nothing named the parallel, show "Which version?" with the 3 to 5 closest (Base, Refractor, X-Fractor…) and a sold photo for each, in place of a sure Base | The Dart scan, and most of the 19 open parallels become one tap | Medium | Web only. Approved Nov 16: one more tap on a clean base slab is fine. |
| 3 | **I. Slab comps from the label.** Search sold listings with the label's own wording (year, set, card #, player, parallel) and keep only sales whose titles name that same parallel. No parallel on the label: ask "Which version?" before pulling comps | Slab comps that match the slab in hand | Small to medium | Web only |
| 4 | **A. Slab label hardening.** Abbreviations (REF, GLD, SLV, XFRACTOR), no "sure" on a partial match (Orange Pulsar is not Orange), variety words that got swallowed by the player line | Slabs with short or unusual variety lines; the Philon slab case | Small to medium | Web only |
| 5 | **E. Load the print runs we already have** (24 files) and use each set's real parallel list in the sold filter | Numbered Topps and Bowman parallels named from the serial; closes leak 6 | Small | Web only. No new data |
| 6 | **D. Hard-cards script.** One command to add a miss, plus the Dart "variety line missed" and Philon slab fixtures (they need B and A to pass) | Keeps every reported miss in the bake-off | Small | Web only |
| 7 | **F. Missing checklists**: Topps Chrome Football 2024-25, Prizm NIL 2025-26, Select, Optic, Mosaic 2024-25 | Card # and player lookups for those sets | Medium, per set | Public checklists, no cost |
| 8 | ~~G. PSA cert lookup~~ | Decided against (Nov 16): PSA confirmed it is paid only, $179 a year for 50 lookups a day. We keep reading the label on the phone, match it to our own catalog, and save the cert # as text the collector can confirm. | n/a | Not doing |
| 9 | **H. A look at the picture** for raw unnumbered parallels | The raw cards text can't settle | Large | Paid. On hold |

### Options that cost money or need an account (not built, for Donnie to decide)

1. **PSA cert lookup: decided against.** PSA confirmed the API is paid only ($179 a year for 50 lookups a day). We don't use it or a PSA token. Slab labels are read on the phone and matched to our own catalog, and the cert # is saved as text the collector can confirm.
2. **A vision model on unsettled raw cards only** (from `docs/scanner-plan.md`): about $0.0005 to $0.001 per scan on the small model, so $50 covers roughly 55,000 to 100,000 scans. It must pick from the set's real parallel list or answer "not sure". Only worth it after fixes A, B and E, when we can see what's still open. **On hold (Nov 16).**
3. **More Trawl usage.** The version picker makes one sold lookup per version a collector opens (same cost as changing the grade: 2 credits on a miss, shared cache for 6 hours, inside the existing 10 a day cap). No new kind of call. Raising the caps or searching more pages would cost more and is not proposed.

No SQL in this PR, and fixes A to F need none.

## Scan sheet, Dec 16

Notes from the first live scan of a 2026-27 Topps #277 blue /150. The Nov 16 pipeline above is unchanged except where this says so.

**Pick list photo.** "Is it one of these?" already draws the collector's crop above the list. The row under it was the empty thumb (a dash) because the list was not given that photo. The row now uses the same crop. A sold photo of that exact card still wins when the search had one.

**Parallel chips.** For base #277 the checklist has two blue parallels printed to /150: Blue Rainbow and Blue Holo Foil. They are different cards, not two names for one. There is no base "Blue" /150 and no base "Blue Foil" /150. Those extra chips are how sold titles are worded, and they stay as separate rows to tap. When the scan reads a color and a print run and more than one checklist parallel at that run carries the color, sold titles do not pick one. The collector taps. `colorRunAmbiguous` in `lib/scan/match.ts`.

**One guess on the pick list.** A High picture match with one card and a card number is the card. Medium or Low, even with a single guess, is the pick list on purpose: we don't confirm a card the picture match wasn't sure of. `picturePlan` in `lib/scan/picture.ts`.

**Not this card.** On Your card, "Not this card?" opens the pick list and the search. A card they pick is saved on the existing scan feedback path as a correction (`was_corrected`, source `pick_list`). A card they find in search is saved the same way, on add. No new column. A photo with no fingerprint still opens the list and stores nothing. Closing the sheet, Scan again, or a new photo clears that correction, so a pick on the next scan is not saved as one. Bake-off unchanged: All with the checklist, 1701 of 1800 right, 99 open, 0 wrong.

## How sure, on the result (Dec 16)

The "Your card" sheet says how sure the read is, under the name. One tap opens one line.

- **Matched.** The picture match was High, or this photo was already confirmed, and the card number and version agree with the checklist. "The photo, the number and the version agree."
- **Check this.** The pick list was shown, or the version is not sure. The line names the versions when two fit, for example "Blue and Blue Ice /150 both fit this card."
- **Not sure.** A raw card came from the text read only, or the player, year, set or card number is missing. The sheet does not show a price as this card's value. It shows "Compare with a sold listing" instead. A slab keeps that price only when the label matches exactly one checklist card, by set and card number or by player, set and year. A grader or cert alone does not, and a player guessed from sold titles does not. Two checklist matches do not.

No database change. The matcher is unchanged. Bake-off, All with the checklist: 1701 of 1800 right, 99 open, 0 wrong, before and after. Every line 0 wrong.

**Type the cert number.** On a slab whose label didn't give a cert, Your card offers "Type the cert number". The collector types the number and picks the grader and grade. It is saved on the card's existing cert field when they add the card. No grading company is contacted. Bake-off unchanged: All with the checklist, 1701 of 1800 right, 99 open, 0 wrong.

## Serial and finish on a raw card, Dec 16

On a raw card, the stamped print run and a finish word that was actually read are used before a parallel is named. A slab label is unchanged.

A print run such as 24/150 is never called Base. The choices are the parallels on our list that are printed to that run. If exactly one of them fits and nothing else that was read disagrees, that is the version. If more than one fits, they stay on the pick list and nothing is filled in. Blue Rainbow and Blue Holo Foil stay two different cards. If that print run is not on our list, the /N stays on the card and the version stays open.

Refractor, chrome, prizm, holo, and foil count only when those words were read. Chrome or Prizm as the name of the set does not count, and a border color is not a finish. If the version we would have named is the paper card and the read says a chrome finish (or the other way around, the word paper), we switch to the matching chrome or paper version when the list has exactly one at that run. If it has none, or more than one, the version stays open. Open still beats a wrong price.

## Remembered photos

When a collector confirms a card, we keep a fingerprint of that photo and can hand the same card back on a later scan. That only happens for a nearly identical photo: 4 bits apart or closer. A reshoot that looks the same is usually 0 to 3 bits apart, so it still matches. Two different slabs photographed on the same stand were 5 bits apart, and the old limit of 6 could return the wrong card. A new angle of the same card is 14 bits or more apart, so recognizing it from a fresh photo needs a later change. The database still allows a distance up to 16. The app is what asks for 4, and that is the line that decides.

## Slab label parallels, Dec 16

A multi-word parallel on the label is that parallel when the card's checklist has the name. "Red Ice" stays Red Ice when the list also has Red and True Red. A color the label does not say is never filled in: if the checklist has no Red Ice, the version stays open. "Autograph - Blue" is a signed Blue, and the color after the dash is the parallel. AU, Auto, Autograph, Signature and Signed on a label mark the card signed. A signed slab whose card number was not read stays signed, and the number stays blank.

## Sold titles when a finish fits more than one parallel

When a finish that was read fits two or more parallels printed to the same run, recent sold titles name one only when every title that names a parallel names that same one, and our list prints it to the run on the card. A lean, a split, or a parallel from another run leaves the version open. Those parallels stay on the pick list and nothing is filled in. A parallel the card itself named is left as it was. Open beats a price for the wrong version.
