# Scanner: the set and the code the back already prints

A miss replay turned up scans where the back already printed the set and the card code, and the scanner still left those fields open. The collector then saved a different code, or no name at all. These reads use the words on the card and the checklist files already in the repo. A field stays open when the read does not prove it.

## What a scan does now

- **81CRA-LP.** A 2026-27 Topps back that prints `81CRA-LP` for Labaron Philon Jr. uses that code, because the checklist lists him there, under 1981-82 Topps Chrome Rookie Autographs Mojo. A code in that shape is kept only when the loaded checklist for the set and years lists it for this player. A made-up code (`23CRA-XX`) or someone else's (`81CRA-DP`) stays open, and the year stays. Codes that are not on the back (`81BR-19`, `WR-LP`, `LU`) are not filled in.
- **2026 Topps Holiday, Die-Cut Ornament.** A back that says `from 2026 Topps Holiday` is that set, even when the front name is garbled. `DCO-16` is Roman Anthony when the line is there and the checklist lists him. The same back with no code keeps the set and the player, and the number stays open.
- **Holiday chrome HC48.** `HOLIDAY` beside the Topps logo, with `HC48` on its own line, is 2026 Topps Holiday `HC48` for Kyle Schwarber. A stamped `/50` is kept. The parallel stays open. The paper card is `H48`. Chrome is the `HC` number, not a different set. A bare `H12` on a Topps back that is not Holiday is not the card number, unless a Topps Holiday checklist lists that code for this player.
- **Stat lines.** `MAJ. LEA. TOTALS` and `YR CLUB` are stat-table headers. They are never the player, and `YR CLUB` is never Topps Stadium Club. If the back does not print a set, the set stays open.
- **A name with no set on file.** Aaron Jones is named from the printed name (Aaron Jones Sr. on our list). 2017 Leaf is not a loaded checklist, so the set stays open, and `A-AJ1` is not turned into a guessed number.

## Bake-off

Measured on this branch's base, before and after the change. Every board stayed at 0 wrong, and no field that was right went open.

- All: **1647 of 1800 right, 153 open, 0 wrong** (unchanged)
- All, with the checklist: **1707 of 1800 right, 93 open, 0 wrong** (unchanged)

Tests: `lib/scan/back-printed-code.test.ts`. A made-up `23CRA-XX` on Philon's back keeps 2026-27 and leaves the number open. `22XYZ-VW` on a Wembanyama back and a bare `H12` on a non-Holiday Trout back leave the number open. `81CRA-LP`, `DCO-16` and `HC48` still name the card.
