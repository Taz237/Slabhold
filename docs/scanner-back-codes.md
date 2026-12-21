# Scanner: the set and the code the back already prints

A miss replay turned up scans where the back already printed the set and the card code, and the scanner still left those fields open. The collector then saved a different code, or no name at all. These reads use the words on the card and the checklist files already in the repo. A field stays open when the read does not prove it.

## What a scan does now

- **Any code on the back.** `81CRA-LP`, `DCO-16`, `HC48` and `H12` are the card number only when a loaded checklist for this card's own set and year lists that exact code for this player. If the year is not settled yet and one of the candidate years has no checklist loaded, another year's list does not throw the code out. If no year is read at all, the code is checked against every loaded list for that set, and it stays only when one of them gives that exact code to this player. `81CRA-LP` is Labaron Philon Jr. in 2026-27 Topps. `DCO-16` is Roman Anthony and `HC48` is Kyle Schwarber in 2026 Topps Holiday. A missing code (`DCO-99`, `23CRA-XX`) or someone else's (`DCO-8` is Aaron Judge, `HC99` is Xavier Edwards, `81CRA-DP` is Darryn Peterson) stays open. The year and the set stay. A bare `H12` on a Topps back that is not Holiday is not the card number. Codes that were never printed (`81BR-19`, `WR-LP`, `LU`) are not filled in.
- **2026 Topps Holiday, Die-Cut Ornament.** A back that says `from 2026 Topps Holiday` is that set, even when the front name is garbled. `DCO-16` is Roman Anthony when the line is there and the checklist lists him. The same back with no code keeps the set and the player, and the number stays open.
- **Holiday chrome HC48.** `HOLIDAY` beside the Topps logo, with `HC48` on its own line, is 2026 Topps Holiday `HC48` for Kyle Schwarber. A stamped `/50` is kept. The parallel stays open. The paper card is `H48`. Chrome is the `HC` number, not a different set. A bare `H12` on a Topps back that is not Holiday is not the card number, unless a Topps Holiday checklist lists that code for this player.
- **Stat lines.** `MAJ. LEA. TOTALS` and `YR CLUB` are stat-table headers. They are never the player, and `YR CLUB` is never Topps Stadium Club. If the back does not print a set, the set stays open.
- **A name with no set on file.** Aaron Jones is named from the printed name (Aaron Jones Sr. on our list). 2017 Leaf is not a loaded checklist, so the set stays open, and `A-AJ1` is not turned into a guessed number.

## Bake-off

Measured against main after #463–#471, 1824 fields. Wrong stayed 0 on every board.

- All: **1669 of 1824 right, 155 open, 0 wrong** (unchanged)
- All, with the checklist: **1729 of 1824 right, 95 open, 0 wrong** on main, **1718 right, 106 open, 0 wrong** here. A checklist from another year no longer drops a code when this year's list is not loaded, so the 2026 Bowman U Chrome cards keep BCP-68 and BCP-16. A card with no year read is still checked against the loaded lists for its set. The other 11 opens are card numbers the loaded list gives to a different player. None became a wrong number. The boards did not move.

Tests: `lib/scan/back-printed-code.test.ts`. `DCO-99`, `DCO-8` on Roman Anthony, and `HC99` on Kyle Schwarber leave the number open and keep 2026 Topps Holiday. The same Holiday back with no copyright leaves `HC99` and `H12` open. A Bowman Chrome back with no year leaves `BCP-91` open. `23CRA-XX`, `22XYZ-VW` and a non-Holiday `H12` stay open. `81CRA-LP`, `DCO-16` and `HC48` still name the card. `81CRA-DP` stays open.

## Added with the corrected test cards

- **Prizm Draft Picks.** `2021 PANINI - PRIZM DRAFT PICKS`, one letter off (`ORAFT`) or wrapped onto the next line, is Prizm Draft Picks, never plain Panini Prizm. A line cut off inside `DRAFT PICKS` proves neither set, so the set stays open.
- **`EMBIID, JOEL`** on one line is Joel Embiid, the same as the two words on two lines. A name in the bio is not the player.
- **`DEBUT - 8/13/2024`** is a date and **`RED SOX #T-90`** is a tied draft pick. Neither is the card number, with or without a checklist loaded. A real `T-4` prints no `#` and still reads.
- **`CHROME` alone** is on Topps Chrome and Bowman Chrome alike. With no Topps or Bowman printed anywhere on the card, the set stays open and the player still shows. A set printed in full stays even when no name was read. `YR CLUB`, on one line or two, is never Stadium Club.
- **Bowman Chrome prospects.** When a set's list of versions names the card's own checklist section, those versions are the card's. Max Clark's BCP-195 `REFRACTOR` /499 is named; two versions at one print run stay open.
