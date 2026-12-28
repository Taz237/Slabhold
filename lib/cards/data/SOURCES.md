# Where the parallel lists come from

Each product row in `panini-parallels.json` and `topps-parallels.json` names its own source in its
`source` field. `official: true` means the maker's own checklist or odds sheet.

## Rows from a hobby checklist page

| Product | Source | Read |
| --- | --- | --- |
| 2024 Bowman Baseball (base, Paper Prospects BP-, Chrome Prospects BCP-) | Cardboard Connection: https://www.cardboardconnection.com/2024-bowman-baseball-cards | 2026-11-13 |
| 2026-27 Topps Basketball (base, and each insert with its own code: Rookie Code RC-, Hardwood Stars HS-, …) | Checklist Insider: https://www.checklistinsider.com/2026-27-topps-flagship-basketball (saved as `scripts/checklist-csv/2026-27-basketball-topps.parallels.json`) | 2026-11-17 |

Notes on 2024 Bowman:

- Only parallels the page lists with a print run (or as unnumbered) are in the file. The page says
  hobby-only details were never added, so anything it does not list is left out, not guessed:
  for one, no Orange, Black or Superfractor row for Chrome Prospects.
- Insert refractors and the autograph parallels are not in the file. Their card numbers match no
  row, so the scanner leaves their parallel open.
- Paper rows are for plain numbers and BP- numbers. Chrome rows are for BCP- numbers. A print run
  two rows share (paper /150, chrome /199) stays open with both as choices.

Notes on 2026-27 Topps Basketball:

- Base rows are for plain numbers. Each insert's rows are for its own code only (RC- for Rookie
  Code), so an insert is never offered the base set's parallels, and the base set never the insert's.
- Sections with no code of their own are left out (The Flagship Collection prints plain numbers
  like the base set; the 1981-82 Topps cards start with digits), and so are the base variations,
  autographs and relics that reuse base numbers. Their parallel stays open.
- The page's slips "Orange 25" and "FoilFractor 1/" are read as Orange /25 and FoilFractor /1.
- Not in the file: a black base parallel numbered /50, sold as a Target Black Friday exclusive (a
  collector scanned one on 2026-12-11; the list's Black is /75). Checked on 2026-12-11 against the
  sources this file allows: Cardboard Connection has no 2026-27 Topps Basketball page yet, and
  topps.com, ripped.topps.com and beckett.com could not be read from the build machine, so no Topps
  odds sheet was found. Nothing was added, and Checklist Insider is not a source any more (below).
  The scanner leaves that card's version open ("Which version?").
  - Its likely name: **Blackout Flash Drop /50**. The team read Beckett on 2026-12-11: it lists the
    Blackout Flash Drop set but gives no print run. That reading was not checked from the build
    machine (beckett.com could not be read from it), so the name is a note here, not a row.
  - Add the row only when a listed source gives the print run (/50), with that page in the row,
    then update `lib/scan/draft-pick-number.test.ts` ("the store's list still has no black /50").

## Print runs filled from the hobby lists

The Topps sheets name the parallels but not their print runs. `scripts/merge-print-runs.ts` fills
the runs from the hobby-checklist lists already in `scripts/checklist-csv/*.parallels.json` (each
names its page). A row filled this way has a `runsFrom` field with that page. Nothing is fetched.

- A run is filled only when the hobby list agrees on exactly one run for that name, in the
  matching base list (never an insert, autograph or variation list). Nothing is overwritten.
- When the lists disagree, or one name would get two runs in two subsets, the run stays unknown.
- The hobby list's numbered parallels the sheet lacks are added, so a run two parallels share
  (Gold and Gold Wave, both /50) stays two choices.
- Rows that already had runs (2023 Topps Chrome, 2024 Bowman) are left as they are, and so are
  rows with no hobby list in the repo. (2024-25 Topps Chrome Basketball and 2025 Topps Update got
  theirs on 2026-12-27, from the sources at the end of this file.)
- Topps products with a hobby list and no list of ours get one, from the hobby list's base subsets
  only, marked `official: false` with the page as `source`: 2024-25 and 2024/2025 Bowman U Chrome,
  2025-26 Bowman Basketball, 2025 Bowman Chrome Sapphire, 2025 Bowman Draft, 2025 Topps Chrome
  Sapphire, 2025 Topps Chrome Update and 2026 Topps.
- 2025 Bowman gets the paper (plain numbers and BP-) and chrome (BCP-) card-number split our 2024
  Bowman list has, so a BP- card's run is read against the paper parallels only.

Run `npx tsx scripts/merge-print-runs.ts --dry-run` to see what it fills, adds and leaves unknown.

# Where the checklists come from (card #, player, team)

`checklists/` holds one file per product and year: every card number, the player on it and the
team. The scanner uses it to look the player up once it has read the year, set and card # off a
card (`lib/scan/player-lookup.ts`). It never guesses: see "How the scanner uses it" below.

`checklists/index.json` is the log. Every file has a row there with its **source** (the page it was
read from, or the maker's file name) and the **day it was read**. Nothing is in the store without
a row.

## Adding a set

Run the import script. Nothing is typed in by hand.

```
npx tsx scripts/import-checklist.ts --sport Football --year 2023 --product "Panini Prizm" \
  --from https://www.cardboardconnection.com/2023-panini-prizm-football-nfl-cards
```

- `--from` is a checklist page (a URL or a saved `.html` file), or the maker's own checklist CSV
  (a `.csv` file: Panini's download from paniniamerica.net/checklist.html works as it comes).
- `--product` is the set name the way Add card spells it ("Panini Prizm", "Bowman Chrome").
- `--add` adds to a file instead of replacing it (Topps Series 2 on top of Series 1: both are "Topps").
- To add many, put a row per product in `scripts/checklist-sources.json` and run
  `npx tsx scripts/import-checklist.ts --all`. Only products not in the store yet are read.
  `--all --refresh` reads every one again.

The script waits between pages, skips a page with no checklist on it, and reports each product as
added, skipped or failed.

## What is in the store today

494 files, 387,314 cards (every year and product in `index.json`). `index.json` has each one's source and the day it was read.

| Sport | Product | Years |
| --- | --- | --- |
| Baseball | Bowman | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Baseball | Bowman Chrome | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Baseball | Bowman Chrome Sapphire | 2024, 2025, 2026 |
| Baseball | Bowman Draft | 2019, 2020, 2021, 2022, 2023, 2024, 2025 |
| Baseball | Bowman's Best | 2023, 2024, 2025 |
| Baseball | Panini Donruss | 2024, 2025, 2026 |
| Baseball | Panini Prizm | 2024, 2025, 2026 |
| Baseball | Panini Select | 2024, 2025 |
| Baseball | Topps | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Baseball | Topps Chrome | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Baseball | Topps Chrome Sapphire | 2024, 2025, 2026 |
| Baseball | Topps Chrome Update | 2023, 2024, 2025, 2026 |
| Baseball | Topps Chrome Update Sapphire | 2020, 2021, 2024, 2025 |
| Baseball | Topps Finest | 2019, 2021, 2022, 2023, 2024, 2025, 2026 |
| Baseball | Topps Heritage | 2023, 2024, 2025, 2026 |
| Baseball | Topps Update | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Basketball | Bowman | 2025-26 |
| Basketball | Bowman U Best | 2023-24, 2024-25, 2025-26 |
| Basketball | Bowman U Chrome | 2023-24, 2024-25 |
| Basketball | Donruss Optic | 2019-20, 2020-21, 2021-22, 2022-23, 2023-24, 2024-25 |
| Basketball | Hoops | 2023-24, 2024-25, 2025-26, 2026-27 |
| Basketball | Panini Donruss | 2019-20, 2020-21, 2021-22, 2022-23, 2024-25, 2025-26 |
| Basketball | Panini Mosaic | 2019-20, 2020-21, 2021-22, 2022-23, 2023-24, 2024-25 |
| Basketball | Panini Prizm | 2019-20, 2020-21, 2021-22, 2022-23, 2023-24, 2024-25, 2025-26 |
| Basketball | Panini Select | 2019-20, 2020-21, 2021-22, 2022-23, 2023-24, 2024-25, 2025-26 |
| Basketball | Prizm Draft Picks | 2019-20, 2020-21, 2021-22, 2022-23, 2023-24, 2024-25 |
| Basketball | Topps | 2025-26, 2026-27 |
| Basketball | Topps Chrome | 2023-24, 2024-25, 2025-26 |
| Basketball | Topps Chrome Update | 2025-26 |
| Basketball | Topps Finest | 2023-24, 2024-25, 2025-26 |
| Football | Bowman | 2026 |
| Football | Bowman U Best | 2024, 2025, 2026 |
| Football | Bowman U Chrome | 2023, 2024, 2025 |
| Football | Donruss Optic | 2019, 2020, 2021, 2022, 2023, 2024, 2025 |
| Football | Panini Contenders | 2023, 2024 |
| Football | Panini Donruss | 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026 |
| Football | Panini Illusions | 2023 |
| Football | Panini Mosaic | 2020, 2021, 2022, 2023, 2024, 2025 |
| Football | Panini Prizm | 2019, 2020, 2021, 2022, 2023, 2024, 2025 |
| Football | Panini Select | 2019, 2020, 2021, 2022, 2023, 2024, 2025 |
| Football | Prizm Draft Picks | 2019, 2020, 2021, 2023, 2024, 2025 |
| Football | Score | 2024, 2025 |
| Football | Topps | 2026 |
| Football | Topps Chrome | 2024, 2025, 2026 |
| Football | Topps Finest | 2024, 2025 |
| Football | Topps Heritage | 2026 |
| Football | Topps Resurgence | 2024, 2025 |
| Hockey | Upper Deck | 2024-25, 2025-26 |

Products through 2023 were read from Cardboard Connection's product pages (2026-11-14), the same
source as the 2024 Bowman parallels above. Its 2024 and later pages are reviews with no player
list.

The 22 products from 2024 on, and Upper Deck hockey, were read from Checklist Insider pages on
2026-11-13 and saved as CSVs in `scripts/checklist-csv/` (one per page, 24 in all: Upper Deck
Series 1 and Series 2 are one product). `scripts/checklist-csv/SOURCES.md` lists each file's
page, sport, year and product. Each was imported from its file, with the page logged as the source:

```
npx tsx scripts/import-checklist.ts --sport Basketball --year 2025-26 --product "Panini Prizm" \
  --from scripts/checklist-csv/2025-26-basketball-panini-prizm.csv \
  --source https://www.checklistinsider.com/2025-26-panini-prizm-basketball --read 2026-11-13
```

- `--source` logs the page a saved file came from, in place of the file's name.
- `--read` logs the day that page was read, in place of today.
- The Series 2 files were imported with `--add`. 2026 Topps is Series 1 only so far.

The `*.parallels.json` files beside the CSVs are that site's parallel lists. The Topps and Bowman
ones feed `topps-parallels.json` through `scripts/merge-print-runs.ts` (above).

### 2025 Topps Chrome Football (read 2026-11-16)

Read from https://www.checklistinsider.com/2025-topps-chrome-football with the page converter, which
writes the same two files the earlier imports kept (`lib/cards/checklist-insider.ts` does the
reading):

```
npx tsx scripts/checklist-insider-import.ts --sport Football --year 2025 --product "Topps Chrome" \
  --manufacturer Topps --title "2025 Topps Chrome Football" \
  --from https://www.checklistinsider.com/2025-topps-chrome-football
npx tsx scripts/import-checklist.ts --sport Football --year 2025 --product "Topps Chrome" \
  --from scripts/checklist-csv/2025-football-topps-chrome.csv \
  --source https://www.checklistinsider.com/2025-topps-chrome-football --read 2026-11-16
npx tsx scripts/merge-print-runs.ts
```

Its base and rookie parallel list is not official. Topps' own odds sheet
(https://cdn.shopify.com/s/files/1/0662/9749/5709/files/2025_Topps_Chrome_Football_Odds.pdf) names
the same parallels with no print runs. The page gives two rookie runs that differ from the
veterans' (Green Wave /100 and Purple Wave /76, against /99 and /75): those two are left unknown.

The page's slips are fixed by `PAGE_CORRECTIONS` in `lib/cards/checklist-insider.ts`, and only those
a person checked: "Kale! Mullings" is Kaleb Mullings (Base Rookies #309 and his two autographs),
"Kurds Rourke" is Kurtis Rourke (#307), "Jandae Barron" is Jahdae Barron (#359), and "JaTMarr
Chase" (a broken apostrophe) is Ja'Marr Chase. The etch list's "Antwane Wells Jr." at #313 is
dropped: Base Rookies #313 is Pat Bryant.

### 2025 Select, Optic and Mosaic Football, 2025-26 Select Basketball (read 2026-11-16)

Card checklists only, read the same way from Checklist Insider:
https://www.checklistinsider.com/2025-panini-select-football,
https://www.checklistinsider.com/2025-donruss-optic-football,
https://www.checklistinsider.com/2025-panini-mosaic-football and
https://www.checklistinsider.com/2025-26-panini-select-basketball. Their parallels come from Panini's
own lists already in `panini-parallels.json`; the page's lists are kept beside the CSVs and not
loaded. 2025-26 Optic and Mosaic Basketball have no page yet (404 on 2026-11-16).

### 2025 Topps Chrome Update Sapphire, 2025 Topps Resurgence, Bowman U Best (read 2026-11-17)

Read the same way from Checklist Insider:
https://www.checklistinsider.com/2025-topps-chrome-update-sapphire-baseball,
https://www.checklistinsider.com/2025-topps-resurgence-football,
https://www.checklistinsider.com/2025-bowman-university-best-football and
https://www.checklistinsider.com/2025-26-bowman-university-best-basketball. No Topps odds sheet with
their parallels was found, so their parallel lists are the pages' own, added to
`topps-parallels.json` by `scripts/merge-print-runs.ts` and marked not official. The page converter
drops the notes the pages put after a team ("RD" for a rookie debut, "/5 (no base)").

The 2025-26 Bowman U Best Basketball page's slips are fixed by `PAGE_CORRECTIONS`: Game Graphs spells
"Tarris Reed JR." (Tarris Reed Jr.) and "Zakiyah Johnson" (ZaKiyah Johnson, as every other section
has her). The Chrome Update Sapphire page lists two #USC45 cards (Tommy Pham and Cal Raleigh), as
Topps printed them; both are kept.

2025-26 Panini Prizm Basketball is the Prizm NIL product (unlicensed: NBA players with no logos,
plus college and high school players). It was already in the store from the same page, with
LaBaron Philon at #103; a fresh read on 2026-11-17 added no new card # and player, so it was left
as it was. There is no Panini Resurgence page (Resurgence is a Topps product).

### 2024-2025 Topps, Topps Update, Chrome Update, Bowman Draft, Donruss, Optic, Select and Mosaic (read 2026-11-17)

Card checklists only, read the same way from Checklist Insider for the popular 2024-2026 sets the
store didn't have yet: 2024 and 2025 Topps (Series 1 and 2 in one file each, like Upper Deck),
2024 and 2025 Topps Update, 2024 Topps Chrome Update, 2024 Bowman Draft, 2024-25 Donruss, Optic,
Select, Mosaic and Topps Chrome Basketball, 2024 Donruss, Optic, Select and Mosaic Football and
2025 Donruss Football, and 2025-26 Donruss Basketball. Each page is in `scripts/checklist-csv/SOURCES.md`. Their parallels come
from the lists already in `panini-parallels.json` and `topps-parallels.json` (none were read
from these pages).

Slips fixed by `PAGE_CORRECTIONS`: the 2024 Topps Series 2 Super Short Print "Jackson Holliday
\"Fun Face\"" is Jackson Holliday, and 2025 Topps' "Kiké Hernández" is Enrique Hernández, as
every earlier year in the store has him. Cards with two or more players, team cards and titled
combo cards ("Bailey Bath") are left out by the importer, as before.

The same day, 2025-26 Donruss Basketball was added and 2026 Topps Series 2 was added to 2026
Topps (Series 1 was already in). 2025-26 Optic and Mosaic Basketball still have no page (404).

Until a product is in the store, the scanner falls back to the sold titles for that year, set and
card # (below).

### One-word names (2026-11-17)

The importer used to drop every one-word name, so Ludacris (2025-26 Prizm #136, Donruss #122),
Ichiro, MIYAVI, Neymar and the like were missing. A one-word name now loads only when:

- the line names a team after it ("136 Ludacris - Music"), so a heading or stray word never does;
- it is one capitalized word of letters (accents are fine), three letters or more, and not one of
  the page's own words (Base, Checklist, Cards, Rookies, Parallels, a set or maker name, a color);
- it isn't the team itself ("Angels", "Tiger" on a Tigers card) or "Mascot";
- it isn't in a mascot, cartoon or sticker section (Mascots, Mickey & Friends, 1975 Zoo's Who
  Stick-Ons): "Paws", "Goofy" and "Gator" are characters;
- it isn't the first or last name of another player in the same product: a cut-off name. That
  leaves out "D'Angelo" (2023-24 Topps Chrome Finesse) and, to be safe, "Ichiro" in 2025 Bowman,
  where a prospect is named Ichiro Cano Hernandez.

- it isn't a short all-caps tag ("TBA", "ACE");
- it isn't on a variation of another player's base card (Screech on 2022 Topps Update #150 Base
  Variations is a photo variation, a mascot).

Plain-text checklist pages (Cardboard Connection) are noisier: "Thrills", "Wins", moons,
landmarks and mascots all read as one word and a team. There a one-word name loads only for the
athletes known by one: Ichiro, Nenê and Pelé.

The Checklist Insider files were imported again from their saved CSVs (same pages, same read
days): 72 one-word cards were added and none removed. The Cardboard Connection files were read
again from their pages on 2026-11-17 and only the new one-word rows were added to each file (294
Ichiro and Nenê cards, where the team is one the file already has); every other row is as it was.
Upper Deck's 2025-26 Young Guns #498 is Tusky, the Utah Mammoth's mascot, printed as a base card:
it loads, since that is the card.

### 2023-2026 sets (read 2026-11-17)

62 more products from Checklist Insider, read with the page converter and loaded from the CSVs
(card checklists only; no parallel list was read from these pages). Each page is in
`scripts/checklist-csv/SOURCES.md`.

- Basketball: 2023-24 Prizm, Optic, Select, Mosaic, Topps Chrome, Topps Finest and Bowman U Best;
  2024-25 Hoops, Bowman U Best, Topps Finest and Prizm Draft Picks; 2025-26 Topps, Hoops, Topps
  Chrome Update and Topps Finest; 2026-27 Topps and Hoops.
- Football: 2023 Optic, Select and Contenders; 2024 Contenders, Score, Topps Chrome, Topps
  Resurgence, Bowman U Best, Prizm Draft Picks and Topps Finest; 2025 Score, Prizm Draft Picks and
  Topps Finest; 2026 Topps, Topps Chrome, Bowman, Donruss, Bowman U Best and Topps Heritage.
- Baseball: 2024-2026 Topps Heritage, Topps Finest and Donruss; 2024-2025 Bowman's Best and Select;
  2024-2026 Prizm; 2026 Bowman, Bowman Chrome, Topps Chrome, Topps Chrome Update and Topps Update;
  2024 Topps Chrome Sapphire, Bowman Chrome Sapphire and Topps Chrome Update Sapphire; 2026 Topps
  Chrome Sapphire and Bowman Chrome Sapphire.

Five more had no Checklist Insider page but do have a Cardboard Connection checklist, read the
usual way from the saved page on 2026-11-17: 2023 Bowman Chrome, 2023 Topps Chrome Update, 2023
Topps Heritage and 2023 Bowman's Best baseball, and 2023-24 Hoops basketball.

Still not in the store, because no page with a player list was found for them (checked on
2026-11-17 against Checklist Insider's full page list and Cardboard Connection):

- Basketball: 2023-24 Donruss, 2025-26 Optic and Mosaic, 2026-27 Donruss (the page has no
  checklist yet).
- Football: 2023 Score.
- Leaf: no Leaf product has a page on Checklist Insider.
- Panini Resurgence: there is no such product. Resurgence is Topps (2024 and 2025 are in).
- Bowman U before 2023 and hockey before 2024-25, as before.

Left out on purpose, so a row is always one player on one card: cards with two or more players,
team cards, league leaders, checklists, empty slots, and mascots and cartoon characters.

### Matching, the back's number and self-heal (2026-11-29)

No set was added on this day. The scan-miss audit pointed at files we already had that did not
load, so the work was in the matching:

- One spelling per product (`checklistPhrase`, `lib/cards/checklist-phrase.ts`): case, accents, "&", apostrophes,
  hyphens, a year in front and the sport behind drop out, and a college Bowman reads the same with
  "University" or "U". "Topps Update Series" is Topps Update, "Topps Series One" and "Topps
  Flagship" are Topps. A test checks every file in `index.json` loads by its own year, product and
  sport, and that no two files share a year, sport and phrase.
- A Panini product line that names a product we list only part of ("DONRUSS ELITE", "CONTENDERS
  OPTIC", "PRIZM MONOPOLY") is that product, never the shorter set: its checklist is another
  product's. "PRIZM NIL" is still filed as Prizm.
- A back read cell by cell (a stat table) now loads its checklist. Only the player's base card's
  number counts there, and only when exactly one bare number is it.

Sets still missing are asked for by the scanner itself (`lib/scan/checklist-heal.ts`): a scan that
read its year and set and found no usable checklist posts the set, year, sport and reason (nothing
else) to `/api/scan/checklist-gap`. That is logged as one `[checklist-gap]` line and, once the
unapplied SQL is in, queued in `public.checklist_gaps`. The team fills the queue with
`scripts/heal-checklists.ts`, which reads each gap through the importers above:

```
npx tsx scripts/heal-checklists.ts --gaps gaps.json          # what each gap would be read from
npx tsx scripts/heal-checklists.ts --gaps gaps.json --run    # read them, one at a time, with a pause
```

Sources it will use, in order: a CSV saved in `scripts/checklist-csv/` (Panini's own download from
paniniamerica.net/checklist.html, saved by hand: that page serves its files through its own app, so
no script fetches them), named `<year>-<sport>-<product>.csv` (`2024-football-panini-absolute.csv`);
then a Cardboard Connection page, through 2023. With no source the set is skipped, the skip line
names the file to save, and the player stays open.

**Checklist Insider is no longer a source.** Read on 2026-11-29, https://www.checklistinsider.com/terms
licenses its pages for "personal, non-commercial transitory viewing only" and says the materials
may not be used "for any commercial purpose" or mirrored on another server. No new page is read
from it and the heal script has no path to it. The files read from it earlier are unchanged; the
team decides what to do with them, and with the older page converter
(`scripts/checklist-insider-import.ts`), separately.

`public.checklist_cache` (same unapplied SQL) holds a checklist for a set the repo has no file for,
so a healed set can go live before its file ships. `loadChecklistsFor` reads it only when the store
has no file for that year and set, and never waits on it past 1.5 seconds.

## Batch read on 2026-12-11

68 files, 83,866 cards, all from Cardboard Connection pages with `scripts/import-checklist.ts --all`
(each row is in `scripts/checklist-sources.json`, each page and the day it was read in `index.json`). 579 files in the store after it.

| Sport | Product | Years |
| --- | --- | --- |
| Baseball | Topps Stadium Club | 2018, 2019, 2020, 2021, 2022, 2023 |
| Basketball | Panini Chronicles | 2019-20, 2020-21, 2021-22, 2022-23 |
| Basketball | Panini Flawless | 2019-20, 2020-21, 2021-22 |
| Basketball | Panini Immaculate | 2019-20, 2020-21, 2021-22 |
| Basketball | Panini National Treasures | 2019-20, 2020-21, 2021-22, 2022-23 |
| Basketball | Panini Spectra | 2019-20, 2020-21, 2021-22, 2022-23 |
| Football | Panini Chronicles | 2019, 2020, 2021, 2022 |
| Football | Panini Flawless | 2019, 2020, 2021, 2022 |
| Football | Panini Immaculate | 2019, 2020, 2021, 2022 |
| Football | Panini National Treasures | 2019, 2020, 2021, 2022 |
| Football | Panini Spectra | 2019, 2020, 2021, 2022 |
| Hockey | O-Pee-Chee | 2017-18, 2019-20, 2020-21, 2021-22, 2022-23 |
| Hockey | Upper Deck | 2016-17, 2019-20, 2020-21, 2021-22, 2022-23 |
| Hockey | Upper Deck SP Authentic | 2015-16, 2016-17, 2017-18, 2018-19, 2019-20, 2020-21, 2021-22, 2022-23 |
| Hockey | Upper Deck The Cup | 2016-17, 2017-18, 2018-19, 2019-20, 2020-21, 2021-22 |

Left out of this batch:

- Pages with no player list (a review only): 2023 Spectra Football, 2022-23 Immaculate and Flawless
  Basketball, 2023-24 SP Authentic and O-Pee-Chee Hockey, 2023-24 Upper Deck Series 2.
- 2015-16 Upper Deck Hockey: the one page lists Series 2 only (#251 to #499), so the Series 1 Young
  Guns would sit under an insert section. Not kept.
- 2023-24 Upper Deck Hockey: only Series 1 has a list. With half the set in the store, a © 2024 card
  whose # is in neither season goes from 2024-25 (likely) to open. Not kept until Series 2 has a source.
- No parallel list was read. These pages are not a parallel source the repo has a script for.

The card text says "Immaculate Collection"; the store files it as "Panini Immaculate" (the Add card
spelling). `lib/cards/checklist-phrase.ts` reads the two as one product. The college set
("Immaculate Collection Collegiate") stays its own.

## Pages with no dash, and shop-link text (2026-12-11)

Some pages print "1 Mike Trout Angels" (2014 Topps Chrome, Bowman Chrome, Stadium Club) or
"1 Roger Maris, New York Yankees" (2014 Allen & Ginter) with no dash before the team. The importer
now splits the team off, but only when the line ends in a team it knows by name
(`lib/scan/team-codes.ts`, plus the older names in `lib/cards/checklist-import.ts`). A comma line
that names no known team (two players, "Michael Eisner, Businessman") is still left out.

Those four files were read again from the same pages on 2026-12-11: 303 to 517 cards (Topps Chrome),
395 to 650 (Bowman Chrome), 237 to 404 (Stadium Club), 194 to 1,908 (Allen & Ginter). Every card the
old files had is still there; the ones that had the team stuck to the name ("Mike Trout Angels")
now have the player and the team apart.

A few pages glue a shop link to a team ("Pelicans - Buy on eBay"). The importer drops those words,
and `scripts/clean-checklist-teams.ts` took them off the 14 files that had them (52 cards). Only
the team name changed; no file was read again.

## How the scanner uses it

Only once the card's own year, set and card # are read. Then, in order:

1. A name the card printed is accepted when the checklist's player at that number agrees with it
   (accents, case, Jr. and a small OCR slip aside), even when our player list doesn't have them.
2. With no name read at all, the checklist names the player only when every section of the
   product puts the same player on that number, and the year was printed on the card (a © year
   alone can be the year after).
   Panini inserts and autographs reuse plain numbers (2025-26 Prizm #24 is thirteen cards). When
   sections disagree, the base sections ("Base", "Base Rookies" and the like) are preferred, but
   only when the card doesn't read as an autograph, an insert or a variation and prints none of
   the other sections' names. If more than one player is still possible, the player stays open.
3. Otherwise the sold titles for that year, set and card # can name the player, when a clear
   majority of them agree.

When no source agrees, the player stays open. A slab is always read off its label.

A shaky name (letters off, or cut short) is a fourth case, stricter on the checklist's side: the
player is the checklist's only when every section puts one player on that number and the printed
name is a near read of that player (`namesNearlyAgree`). Sections that disagree leave it open.

The back's number: when the front's # is empty, or is not the player's on the checklist, a bare
number on the back is the card # once the checklist has the player there (exactly one such number).
With no name read at all, the checklist's player at that number must be on the team the card
printed, the back must print one or two bare numbers (not a stat table), and the year must be
printed for the player to be named.

## Versions kept on a checklist section

Some products number each insert and autograph section on its own ladder (Red is /199 in one
section and /99 in the next), so one list per product would be wrong. For those, the section in
`checklists/<file>.json` carries its own `versions` (name and print run) and, when the runs change
card to card, `versionCards` (the card #s the list is for). The scanner only uses them to fill
"Pick your version": they never name a card's parallel.

| Product | Section | Source | Read |
| --- | --- | --- | --- |
| 2022-23 Panini Prizm Basketball | Base | Cardboard Connection: https://www.cardboardconnection.com/2022-23-panini-prizm-basketball-nba-cards (the base parallel rundown; the same list is the 2022-23 row in `panini-parallels.json`) | 2026-12-16 |
| 2023 Panini Illusions Football | First Impressions Autographed Memorabilia | Checklist Insider: https://www.checklistinsider.com/2023-panini-illusions-football ("Versions: Base /399; Red /199; Blue /99; Black /50; FOTL Black Ice /50; Gold /25; FOTL Green /10; Green /10; FOTL Purple 1/1; Purple 1/1") | 2026-11-19 |

Notes:

- The page's Downloads tab lists each card's base print run. The ladder above is kept only for the
  21 cards whose base is /399 (`versionCards`). A card whose base is /199, /99, /50 or 1/1 has a
  shorter ladder the page doesn't spell out, so it gets no list and stays open.
- `scripts/import-checklist.ts` rewrites a checklist's sections from the page and does not carry
  `versions` over. After a re-import of this file, add them back (lib/scan/version-list.test.ts
  fails if they go missing).

## Baseball Prizm and Select print runs (2026-12-16)

Base parallels only, from Panini's own checklist download
(`POST https://support.paniniamerica.net/get-physical-checklist`, activity 8, which is baseball).
A row is kept when that base card set has one print run for every card in it, or none. The run is
the file's SEQUENCE. Autograph, signature, memorabilia, relic, jersey and patch card sets are not
parallels of the base card, so they are not in the list. Insert parallels are not in the list
either: a run that belongs to an insert is not copied onto the base card. The name is the card set
with "Base Prizms " or "Base Set - " taken off. Select keeps the tier in the name, because the
same color is a different run on Concourse, Premier and Diamond.

| Product | Rows | Source |
| --- | --- | --- |
| 2025 Panini Prizm Baseball | 33 | https://support.paniniamerica.net/get-physical-checklist?activity=8&year=2025&brand=Panini&program=1448 |
| 2026 Panini Prizm Baseball | 55 | https://support.paniniamerica.net/get-physical-checklist?activity=8&year=2026&brand=Panini&program=1541 |
| 2025 Panini Select Baseball | 97 | https://support.paniniamerica.net/get-physical-checklist?activity=8&year=2025&brand=Panini&program=1483 |

Notes:

- 2025 and 2026 Prizm base Blue and Premium Box Set are both /199. A card that only shows /199 stays open, with both as choices.
- The files have no base parallel numbered /87. That run stays open.
- 2025 Select Concourse Gold, Gold Flash, Gold Ice and Gold Pulsar are all /10. /10 stays open, with those as choices.
- 2026 Panini Select Baseball is not in this download. Program ids 1100 through 1899 were read on 2026-12-16. None is 2026 Select baseball.
- 2025-26 Panini Immaculate Basketball and 2025-26 Panini One and One Basketball are not in the download either. The newest Immaculate and One and One basketball files it has are 2024-25. Cardboard Connection has no page for either (404 on 2026-12-16).
- 2026-27 Topps Basketball Black /50 was checked again the same day. Cardboard Connection has no 2026-27 Topps Basketball page (404). topps.com, ripped.topps.com and beckett.com still could not be read from this machine. No row was added.

## 2022-23 Panini Prizm basketball parallels (read 2026-12-16)

The card list was already in `2022-23-basketball-panini-prizm.json` (same page, read 2026-11-14).
The page's base parallel rundown was not in the file, and `panini-parallels.json` had no 2022-23
Panini Prizm basketball row, so a slab that says Red Ice stayed open.

Read again from https://www.cardboardconnection.com/2022-23-panini-prizm-basketball-nba-cards on
2026-12-16. The Base section's `versions`, and one product row in `panini-parallels.json`
(`official: false`, that page as `source`), are the page's "Base Prizms Parallels Rundown":
53 names. A name with one print run keeps that run (Red /299, Black 1/1). A name with no run
on the page is unnumbered. Nothing else was added.

- The rundown prints "Gold Sparke Prizms - #/24". The same page's Sparkle line is "Gold #/24",
  next to Red, Blue #/144 and Green #/8, which the rundown calls Red Sparkle, Blue Sparkle and
  Green Sparkle. The stored name is Gold Sparkle.
- "Choice Blue Yellow & Green" is stored as "Choice Blue Yellow and Green", the spelling the
  2020-21 Prizm list already uses. The page's Choice line also writes it "Blue/Yellow/Green".
- "Lucky Envelopes" is the rundown's spelling. The shorter base line on the same page says
  "Lucky Envelope".

Left off, not guessed:

- The page's other sections (Rookie Variation Fast Break, Champion Signatures, the autograph
  sets, the inserts) print their own shorter ladders. Those were not copied onto those sections.
  Jabari Smith Jr. #228 is in Base and in Rookie Variation Fast Break. Two version lists at one
  number mean neither list is that card's. The base list is the one a Red Ice base slab needs.
- No Panini CSV for this year is in `scripts/checklist-csv/`, so the row is not marked official.
- A re-import of `2022-23-basketball-panini-prizm.json` drops `versions`. Add the base list back.
  `lib/scan/real-checklist-parallels.test.ts` fails if Red Ice is missing.

## 2009-10 Upper Deck Draft Edition basketball

No checklist file was added. Looked for on 2026-12-16:

- Cardboard Connection has no page for it. The site search is empty, the post sitemaps have no
  Draft Edition basketball URL, and the likely addresses 404 (including
  https://www.cardboardconnection.com/2009-10-upper-deck-draft-edition-basketball).
- Upper Deck's own posts name the product and do not list the cards
  (https://upperdeck.com/packs-to-the-people-2009-10-upper-deck-nba-draft-edition/,
  https://upperdeck.com/ricky-rubio-is-hot-and-so-are-his-cards/).
- A Sports Collectors Digest preview
  (https://sportscollectorsdigest.com/news/draft-edition-basketball-ud) quotes Upper Deck and
  says the set is 133 cards. It does not list them.

Hobby checklists and price guides that do list the cards were not used. No row was guessed.
A label "2009-10 UPPER DECK DRAFT EDITION" is still read as set "Upper Deck", with "DRAFT EDITION"
left on the variety line.

## Doubled lists, missing runs and new lists (2026-12-27)

Checklist Insider was not opened, and nothing here is from it, though its pages came up in searches.

**2024-25 Panini Prizm and Donruss Optic basketball.** Panini's files name a card set twice when some
of the base set's cards are Legends ("Gold" and "Legends Prizms Gold", both /10). Those cards are
numbers in the one base set, so the 157 "Legends" rows were taken out. Each had a twin at the same
run (one misspelled, "Choice Cherry Blossum"), except the bare "Legends", which is the base card. A
card saved as "Legends Prizms Gold" still reads as Gold.

**Lists and runs added.** Base cards only.

| Product | Names | Print runs |
| --- | --- | --- |
| 2024-25 Topps Chrome Basketball | Topps odds sheet (already in the file) | Topps' product text as two shops carry it: https://www.steelcitycollectibles.com/i/2024-25-topps-chrome-basketball-hobby-box and, for the Geometrics, https://cardsmithsbreaks.com/full-checklist/2024-25-topps-chrome-basketball-breaker-delight/. Checked against the odds sheet. |
| 2025 Topps Update Baseball | Topps odds sheet (already in the file) | Topps: https://ripped.topps.com/topps-2025-update-series-guide/ |
| 2025 Panini Absolute Football | `scripts/checklist-csv/2025-football-panini-absolute.csv` (Panini) | the same file's SEQUENCE |
| 2025-26 Topps Basketball | Topps: https://ripped.topps.com/topps-basketball-2025-26-collectors-guide/ and https://cdn.shopify.com/s/files/1/0662/9749/5709/files/2025_26_Topps_Basketball_Odds.pdf | the Topps guide. Checked against the odds sheet. |
| 2025 Topps Baseball (Series 1 and 2, one list) | Topps: https://ripped.topps.com/2025-topps-baseball-series-1-checklist-spotlight-product-2/ and https://ripped.topps.com/2025-topps-baseball-series-2-checklist-spotlight/ | the same two pages |
| 2026 Topps Chrome Baseball | https://cdn.shopify.com/s/files/1/0662/9749/5709/files/2026_Topps_Chrome_Baseball_Odds.pdf | Topps' product text as shops carry it: https://www.diamondcardsonline.com/2026-topps-chrome-baseball-jumbo-box/ (and `-blaster-box/`), https://www.steelcitycollectibles.com/i/2026-topps-chrome-baseball-mega-box, https://breakpointchicago.com/products/2026-topps-chrome-mlb-breakers-delight. Checked against the odds sheet. |
| 2026-27 Topps NBA Hoops Basketball | https://cdn.shopify.com/s/files/1/0662/9749/5709/files/2026-27-Topps-Hoops-Basketball_Odds.pdf | https://theshoppesportscards.com/blog/19089/2026-27-Topps-NBA-Hoops-Basketball-Product-Guide-Box-Formats-Parallels-and-Rookie-Autographs, which cites Topps' sheet. Checked against the odds sheet. |

**How a run is checked.** In one box type every version falls in proportion to its print run, so odds
x run is one number for all of them: 2024-25 Topps Chrome hobby is about 4,825 for each version from
/350 down to /5. The odds are in `lib/cards/topps-odds.fixture.ts` and
`lib/cards/parallel-list-fixes.test.ts` fails on a run that doesn't fit. A shop's page alone is not
enough for a run; the odds have to agree.

Left open, not guessed:

- Frozenfractor (each card has its own small number), and every version Topps gives no number for.
- 2024-25 Topps Chrome: Cardboard Connection's page has other runs (Purple /349, Speckle /299,
  Blue /75) and calls its odds estimates from the year before. They don't fit Topps' odds, so they
  were not used.
- 2026-27 Hoops: Pixel Burst Magenta /399 and Teal /299 are not on the odds sheet, so their runs
  aren't checked that way. Topps says Pixel Burst starts at /399
  (https://ripped.topps.com/2026-27-topps-hoops-basketball-which-box-is-best/). With Light Burst Teal
  also /299, that run stays open.
- 2025-26 Topps Basketball: the odds sheet also names store versions (Blackout, Surge, Flash Drop,
  Cart Load, Cyber Circuit, Doorbuster) with no print run on a page read here. Not in the list.
- 2025 Topps Baseball: Topps gives no number for First Card, and names no Series 2 holiday versions
  but the Waves. The Sandglitter, Topps foil pattern and black versions are on neither page. Not in the list.
- 2025 Topps Update: First Card, Independence Day, Canvas, Memorial Day Camo, Wood, the Diamantes and
  Printing Plates have no number on Topps' page.
- 2026 Topps Chrome: Blue Topps Refractor (Fanatics boxes) has no number on a page read here.

Still to do from the team's list: 2025-26 Donruss Optic Basketball (no checklist file here yet).

## 2026 Bowman Baseball (2026-12-27)

- Names: Topps' odds sheet, https://cdn.shopify.com/s/files/1/0662/9749/5709/files/2026_Bowman_Baseball_Odds.pdf, spelled like our 2025 list.
- Print runs: Topps' product text as shops carry it:
  https://undergroundcasebreaks.com/product/2026-bowman-baseball-hobby-box/ (hobby),
  https://www.steelcitycollectibles.com/i/2026-bowman-baseball-blaster-box (the Greens and Firefractor),
  https://cardsmithsbreaks.com/full-checklist/2026-bowman-baseball-breaker-delight/player/ (the Geometrics).
  Every one but the Superfractor and Printing Plates (one-of-ones) is held against the odds in
  `lib/cards/topps-odds.fixture.ts`. Checklist Insider's page came up in a search and was not used.
- Split like 2025 Bowman: plain numbers and BP- are paper, BCP- is chrome. Inserts and autographs
  have their own codes and get no list.
- Purple Pattern is /250 and Blue Pattern /150 this year (2025 had /199 and /125).

Left off, not guessed:

- Yellow Geometric /75: two shops list it, Topps' odds sheet doesn't.
- Shops say "Rose Gold Mini-Diamond" /15 where Topps' sheet says Rose Gold X-Fractor. Topps' name is used.
- Packfractor Variation /89: only some prospects have one and its odds can't be checked the same way,
  so a /89 stays open.
- The base-card variations (Red RC, Etched in Glass) and the autographs' own versions.

## Panini Mosaic, sections by card number (2026-12-28)

Panini's Mosaic files list every version again for each named section of the base set (NBA Debut, City
Edition, National Pride...). In all five lists the sections have the same versions at the same runs as
the plain cards. They are still different cards, with the name printed on them and their own card
numbers, so nothing was taken out. `cardRanges` on the product says which numbers each section holds,
and a card is offered only its own section's versions. Sold titles are still read against every name.

| Product | Where the numbers come from |
| --- | --- |
| 2023-24 Basketball, 2024 and 2025 Football | `scripts/checklist-csv/` (Panini), which names each section |
| 2024-25 Basketball | Panini's file has one "Base" section in the same order as 2023-24, with 201 to 250 marked RC. The section names at 251 to 300: https://cardsmithsbreaks.com/full-checklist/2024-25-panini-mosaic-basketball/ |
| 2023 Football | https://www.cardboardconnection.com/2023-panini-mosaic-football-nfl-cards. National Pride 251 to 270, Hall of Fame 271 to 280, Rookies 281 to 380. NFL Debut is numbered 1 to 20 on its own, so those numbers keep both. |

Panini's typo "Mosiac" (4 rows in 2023-24 Basketball) is spelled right now. A card saved with it still matches.
