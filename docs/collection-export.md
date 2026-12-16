# Export collection

A signed-in collector can save their own cards as a spreadsheet from Collecting settings (profile menu, then Collecting settings). The file is built in the browser from the cards already loaded for that account. Values the collection has already shown are reused. Any card still missing a value is read with the same card-values request the collection page uses, and only for that collector's card ids.

The file is UTF-8, with a header row. The columns are player, year, set, card number, parallel, serial, grader, grade, cert, date added, and last value shown. A text cell that starts with =, +, -, @, a tab, or a carriage return gets an apostrophe inside the cell, before the text, and is then quoted, so a spreadsheet does not run it as a formula. The last value stays a number, with no apostrophe. A cell stays blank when that detail was not on the card, or when no value has been shown. A raw card leaves grader, grade, and cert blank. A graded card splits the slab into grader and grade. The name is `slabhold-collection-YYYY-MM-DD.csv`.

On a phone that can share a file, including the iPhone app's web view, the share sheet opens with the file. Everywhere else, the file downloads. An empty collection shows "No cards to export yet" and does not save a file.

No database change. The export does not write anything, and it does not add a new request that can read someone else's cards.
