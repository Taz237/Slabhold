# Scanner opens, Dec 16

The offline bake-off, **All, with the checklist**, started at **1701 of 1800 right, 99 open, 0 wrong**. Open means the scanner gave no answer, so the collector picks. Wrong means it named the wrong card. The rule stays: open beats wrong.

Each scan is scored on six fields: player, year, set, card number, print run, and parallel. 300 scans, 1800 fields. The 99 opens are those fields. A scan can be open on more than one field for the same reason.

This note groups every open. The change in this pull request fixes the biggest group we could fix without adding a wrong answer. After it: **1707 of 1800 right, 93 open, 0 wrong**. The board with no checklist loaded moved the same six fields: **1641 of 1800 right, 159 open, 0 wrong** to **1647 right, 153 open, 0 wrong**. Every line on both boards stayed at 0 wrong.

## The 99 opens

| Group | Opens | Example |
| --- | --- | --- |
| The card number is not in the read. The front has no number, or the back missed it. A jersey, an age, a stat, a cert, or a serial is not the card number. | 18 | Josh Allen Prizm, front only. The front says `#17 \| QB`. The card is #31. 17 is the jersey. |
| A slab's variety line is only part of a longer parallel, so we ask which version. Stars can be Red Stars. RED can be Red Stars. STAR5 is a misread. The slab tests require the question. | 14 | Puka Nacua 2023 Donruss Optic #238. The label says STARS, and the real card is Stars, but Red Stars would read the same if STARS was all that showed. |
| The fixture leaves the card number blank. Naming any number scores as wrong, so the only safe result is open. | 12 | 1987 Topps Darryl Strawberry, front only. The front has the year and the name, and no card number. |
| Front only, and the year is not printed anywhere on the card. | 11 | 2024 Bowman Aidan Miller, front only. 1st Bowman and /299 are there. The year is not. |
| The label says Black and the card is /50, but 2026-27 Topps has no Black /50 on its list. The tests say to ask, not to invent it. | 8 | Labaron Philon Jr. 2026-27 Topps #277, 50/50. |
| The year and the set were read, and the player was not. The scanner used to drop the whole card. **Fixed here.** | 6 | 2025 Panini Prizm, Dallas Cowboys on the front, no name. The back says 2025 Prizm. A bare 332 is not the card number, and it is not Jaxson Dart. |
| Orange Pulsar and Purple Pulsar are both /175, and the color is not printed. | 5 | Labaron Philon Jr. 2025-26 Prizm #103, 70/175. |
| The set name is not in the read. A team and a name are not a set. | 4 | Darryn Peterson, front only, Utah Jazz and RC. No Topps line, so the set stays open. |
| The serial was read one off (/298 on a /299 card), and the sales do not agree on a correction. The run stays the misread, which scores as open, and the color stays open with it. | 3 | Aidan Miller Bowman, OCR read 137/298. |
| The color is not printed, the card is not numbered, or the sales do not all name one color. | 3 | Jaxson Dart Mosaic, front only, 121/199 Orange. Orange is not a word on the card. |
| A slab label's card number was not read (covered, cut off, or a lone number that is not his). | 3 | Puka Nacua Optic, the right half of the label covered. |
| Color words and a serial, and no player. The card is not shown. PRIZM alone is also Draft Picks and the WNBA set, so it is not enough to name a set. | 3 | A line that says PRIZM, GOLD ROOKIE, RED WAVE, 02/10. Nobody's card. |
| Two readings of the serial disagree (/149 or /199), so the run and the color stay open. | 2 | Drake Maye Prizm Red Wave. The front reads `O45/l49`. |
| The prospect code is not on any checklist we have, so the set stays open. | 1 | Roman Anthony, glare, BCP-142. Bowman and Bowman Chrome both use that kind of code, and neither checklist has him there. |
| The label says Tiger Stripe. The 2023-24 Prizm list has Choice Tiger Stripe, not Tiger Stripe. Naming the shorter one would guess that a word was missed. | 1 | Victor Wembanyama 2023-24 Prizm #136. |
| Several gold parallels are /50, and the card does not print which one. | 1 | Labaron Philon Jr. 2026-27 Topps #277 Gold Rainbow, 50/50. |
| Silver is not a word on the card, and the card is not numbered. Sales are not allowed to flip an unnumbered card to Silver. | 1 | Jayden Daniels 2024 Prizm #347 Silver. |
| Optic Preview Pink is not printed. Both saved sales say it, and an unnumbered card's sales are not allowed to name the color. | 1 | J.J. McCarthy 2024 Donruss #303. |
| Green is not printed, and there are no sales yet. | 1 | Makai Lemon 2026 Topps Inception #RAV-ML. |
| The 277 was not read at all on a black /50. | 1 | Labaron Philon Jr., 50/50, no 277 on either side. |

18 + 14 + 12 + 11 + 8 + 6 + 5 + 4 + 3 + 3 + 3 + 3 + 2 + 1 + 1 + 1 + 1 + 1 + 1 + 1 = 99.

## What this change fixes

Six opens, three scans. The words were already on the card. The scanner threw them out because it had no player name.

- A 2023 Prizm back that says `2023 PANINI - PRIZM FOOTBALL`, with no name and no card number. The year and the set now show. The player and the card number stay open.
- A 2025 Prizm back that says the same kind of line, with Dallas Cowboys on the front and a bare 332. The year and the set now show. 332 is not treated as the card number, and the player is not filled in as Jaxson Dart.
- A Bowman card with a school in the header, the Chrome trademark line, and a © 2026, and no name. That is Bowman U Chrome, 2026. The card number stays open, because BCP-12 was not read.

A college Bowman card with no Chrome line still has no set. Bowman U has more than one product, and the scanner does not guess.

## What we tried and did not ship

- **Name the set from the word PRIZM alone**, on the GOLD ROOKIE / RED WAVE lines, and keep the /10. The bake-off would have gone to 1709 right and 91 open, still 0 wrong, because that fixture's true set is Prizm and the two color lines cancel each other. Dropped. PRIZM is also the logo on Draft Picks and the WNBA set, and a single color on a card like that would have been called the parallel.
- **Fill a missing card number from the checklist** when we already have the player, year, and set. Every one of those opens has the player on more than one card in that set, or the checklist's number is not the fixture's number. Picking the base card would have named the wrong card for an insert.
- **Add Black /50** to the 2026-27 Topps list. The list does not have it, and the tests say the version stays a question until a listed source adds it. Checklist files were not edited.
- **Name Stars, Red, Holo, or STAR5** on the Nacua slabs. A hidden word (Red Stars, Blue Stars) reads the same as the short word. Those scans are required to ask.
- **Pick Orange Pulsar from /175.** Purple Pulsar is /175 too.
- **Turn a serial read as /298 into /299.** The sales in those scans do not agree, and a real /298 card would become a wrong.
- **Name Tiger Stripe** because the label says it. This year's list only has Choice Tiger Stripe. The shorter name is what a missed word looks like.
- **Use the only year our files have for a player** (Cam Ward is only in 2025 Prizm Draft Picks). One open, and a player whose other years we have not loaded yet would get the wrong year.
