# Scanner opens, Dec 16 daytime

## Dec 16 daytime

The offline bake-off, **All, with the checklist**, on main before this change: **1701 of 1800 right, 99 open, 0 wrong**. After: **1701 of 1800 right, 99 open, 0 wrong**.

With the open draft pull requests #463 through #471 merged in that order, the same line is **1729 of 1824 right, 95 open, 0 wrong** before this change and **1729 of 1824 right, 95 open, 0 wrong** after it. The line with no checklist on that stack is **1669 of 1824 right, 155 open, 0 wrong**, before and after.

Wrong stayed 0 on every line of both boards. Nothing that was right fell open.

The 99 opens are grouped in `docs/scanner-opens-dec16.md`. Six of them are the year and the set on a card with no player, fixed on that branch. The rest of the year opens are front-only scans that do not print a card code. The one set that is still open with a code on it is Roman Anthony BCP-142, and no loaded checklist has him at that code. Those stay open. A second year or a second set of the same player and code stays open too.

What this change fills is the scan those misses do not cover. The code was read, and exactly one loaded checklist row has that player at that code.

- 1ST BOWMAN and BP-27, Aidan Miller, and the team missed or read as PHILLIES (that word does not name the sport). The year is 2024. Bowman was already on the card.
- BCP-220, Roman Anthony, and no year anywhere. The set is Bowman Chrome and the year is 2023. Bowman Chrome Sapphire repeats the code and is not a second set.
- The same code in a second year's checklist, or on two sets (BCP-71 is on Bowman and on Bowman Sapphire), stays open. A code no checklist has him at stays open. No player, and the code does not pick a name or a year.

Tests that failed before the fix, in `lib/scan/unique-code.test.ts`: the BP-27 front with no team, the BP-27 front with PHILLIES, BCP-220 with no year, and the load of every Bowman product when a chrome code has no year. The two-year and two-set traps passed before the fix and still pass.
