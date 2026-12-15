# Checklists for scans that missed

Read 2026-12-15. Branch `cursor/missed-checklists-d48e`.

Cards, numbers, teams and print runs are only what the page listed. A parallel whose run is "or less", a per-box odd, or named differently on the two pages that share a section is left out. Dual-player lines the checklist prints as two players on one number are kept as two rows, the same way the importer keeps them. Older branches `checklists/panini-batch-1`, `claude/panini-2025-checklists` and `claude/scanner-missing-checklists-7vaa4i` had none of these five sets.

## Added

| Sport | Year | Product | Cards | Source |
| --- | --- | --- | --- | --- |
| Baseball | 2021 | Topps Heritage | 2512 | https://www.cardboardconnection.com/2021-topps-heritage-baseball-cards and https://www.cardboardconnection.com/2021-topps-heritage-high-number-baseball-cards |
| Basketball | 2025-26 | Topps Inception | 488 | https://www.steelcitycollectibles.com/storage/pdf/product_checklists/2025-26-Topps-Inception-Basketball-Checklist.pdf |

The Inception PDF says the checklist is provided by Topps. topps.com/pages/checklists lists 2025-26 Topps Inception Basketball. A direct download from topps.com was blocked, so the PDF was read from that copy. Base parallels are from Topps' own collector guide, read the same day: https://ripped.topps.com/2025-26-topps-inception-basketball-cards-collector-guide/ (Purple /150, Pink /99, Red /75, Holo Gold /50, Blue /25, Camo /10, Inception 1/1). The guide's examples of one autograph parallel (Red Electricity /16, a Blue /25) are not the full ladder for those sections, so those sections have no version list.

2021 Heritage base print runs that both the series-1 page and the High Number page state the same way are on Base: Black Border /50 and Flip Stock /5. Base Mini is /100. Real One Autographs Special Edition Red Ink is /72. Real One Triple Autographs are /5. 1972 Cut Signatures are 1/1. Clubhouse Collection Dual, Triple and Quad Relics are /72, /25 and /10, each with a Patch 1/1. Autographed relic sections whose base run is "or less" keep only the Patch 1/1.

Left off on purpose:

- Series-1 base #216 Cavan Biggio. The page says that base card was not issued and High Number inserts it. It is the one card in Base Update. His Mini #216 stays.
- Series-1 Red Border (3 per Target Giant Box, not a serial) and the French variation (cards 1-400 only). High Number's base list does not include them, and one version list covers the whole merged Base section.
- Chrome refractors. Series 1 and High Number name the colors differently (Red /372 against Red Border /372), so neither ladder was copied onto the merged Chrome section.
- Gold on Clubhouse Collection Relics. Series 1 says /99 or less. High Number says /99.
- The Inception PDF text layer prints "Detriot" once (Launch #12) and "Trailblazers" on some rows. Every other row of the same file says Detroit Pistons and Portland Trail Blazers, so those are the team names stored.

## Already on main, not replaced

2025-26 basketball already had Bowman, Bowman U Best, Hoops, Panini Court Kings, Panini Donruss, Panini Prizm, Panini Select, Topps, Topps Chrome, Topps Chrome Update, Topps Finest and Topps x Bob Ross. Baseball already had Topps Heritage for 2012-2018 and 2022-2026.

## Looked for, no card-by-card list I could trust

Checked Cardboard Connection, Beckett news and set pages, Topps' checklist index, and Panini's product pages. A page that names the product or a handful of cards, with no player list, was not used. Checklist Insider was not used.

- 2025-26 Panini Immaculate basketball. Cardboard Connection has no page (the 2025-26 Immaculate URLs are 404). Beckett's set pages for Immaculate Collection subsets (Rookie Patch Autographs Platinum and Pink, read 2026-12-15) give a card count and no players. Panini's checklist search did not return a 2025-26 Immaculate Collection file. Panini's own 2025-26 Select page names an insert, Immaculate Rookie Introductions, and the checklist widget on that page says no data was found, so that insert was not copied into an Immaculate file. The VJ Edgecombe /99 miss stays open until a full Immaculate list is published.
- 2025-26 Panini One and One basketball. Cardboard Connection URLs are 404. Beckett's subset pages (Rookie Seasons Signatures, Precision Jersey Autographs and others) give a card count and no players. No Panini checklist file was found.
- 1997-98 Fleer Ultra basketball. Cardboard Connection has the 1996-97 Ultra checklist and the 1997-98 URLs are 404. Beckett news for 1997-98 Ultra is 404. A Beckett marketplace listing describes the set (150 cards, then 125) and does not list the cards.

## Names filled in after the first read

Read 2026-12-15, same pages as the table above. Checklist Insider was not used.

The series-1 Heritage page lists seven base cards the importer leaves out (a digit in the name, the words "World Series", or more than four words). They are in the file now, titled the way that page prints them. A card with one team uses that team's index. A card with no team uses -1, the same as #365 Cy Young Award and #366 MVP Award, which were already in the file.

| # | Name stored | Team |
| --- | --- | --- |
| 26 | Game 1 | Los Angeles Dodgers |
| 27 | Game 2 | Tampa Bay Rays |
| 28 | Game 4 | Tampa Bay Rays |
| 29 | Game 5 | Los Angeles Dodgers |
| 30 | Game 6 | Los Angeles Dodgers |
| 367 | Willie Mays World Series MVP Award | none |
| 368 | Rookie of the Year Award | none |

Source: https://www.cardboardconnection.com/2021-topps-heritage-baseball-cards (Base Set Checklist). The High Number page does not list these numbers. Cross-checked https://baseballcardpedia.com/index.php/2021_Topps_Heritage. That page agrees on #365-368. For #26-30 it names the players in the photos (Mookie Betts WS GM1, Brandon Lowe WS GM2, Willy Adames / Brett Phillips / Hunter Renfroe WS GM4, Clayton Kershaw WS GM5, Mookie Betts WS GM6). Those captions were not stored. The Cardboard Connection lines are the titles, and #28 there is one card, not three players.

2025-26 Inception base #40 was "Nikola Jokič" in the Topps PDF. Splashdown S-9 in the same file is "Nikola Jokić". Base #40 now matches S-9. No other Inception row changed.

## Panini Prizm and Select baseball parallels

Not added. The Panini files already in `scripts/checklist-csv/` for 2024, 2025 and 2026 Prizm and 2024 and 2025 Select are card number, player and team only. They have no parallel name and no print run. No Beckett or Cardboard Connection page with those runs was found on 2026-12-15.
