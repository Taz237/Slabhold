# Where a last sale happened

The scan result, the card page, and the signed-out public card can add a marketplace after the sale date ("Nov 28 · eBay"). That name is shown only when the sale's own record carries one, and only when it is a known marketplace: eBay, PWCC, Goldin, Heritage, COMC, Fanatics Collect, or MySlabs. The name is shown in that spelling.

Anything else is left off. That includes a blank name, a name longer than 24 characters, "eBay data", and the names of where we fetched the price (trawl, quick-comp, collections, and the same words with different spelling). Hidden characters are removed before the name is checked. The listing platform on a comp row is a fixed label, not the sale's marketplace, so it is not shown.

Stored sold rows have no marketplace column. Until a marketplace is stored on the sale, collectors see the date only. Storing one would need a database change.
