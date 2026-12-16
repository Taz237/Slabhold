# Photo memory

When a collector confirms a scan, we remember that photo. The next time they photograph the same card, we should be able to name it right away.

Today that memory is one rough fingerprint of the whole photo. It only recognizes a picture that is almost the same pixels: the same distance, the same angle, the same crop. Tilt the card, step closer, or shoot from the side, and it looks like a card we have never seen. On 71 test photos, only 2 of the 6 same-card pairs were close enough. Those two were near-identical reshoots. The other four were the same card from a new angle, and they missed.

This change keeps a small description of each confirmed photo and lines the new photo up with it before comparing. Shift, turn, and size are allowed. Color is only a veto: a look-alike parallel (the same design in another color) must not become a match.

A wrong card is worse than no card. A wrong match puts the wrong card, and the wrong price, in someone's collection. If we are not sure, we say nothing, and the scan reads the card the way it does today.

**The database change is not applied.** Until someone reviews and applies the migration, a scan behaves exactly as it does now. No new error, and the old fingerprint still works.

## What a collector gets

After the migration is applied, a card they have already confirmed can be recognized from a new photo, including one taken at a different angle, distance, or tilt. When the photos do not line up strongly enough, or the colors look like a different parallel, we do not guess. The scan continues as it does today.

Until the migration is applied, nothing changes for anyone.

No new charge comes with this. We do not store the photo, we do not call a new service, and the amount of data is capped so it stays inside the database we already have. The numbers are below.

## What the phone makes

The phone already shrinks the photo twice: once to a small JPEG (about 1024px on the long side) to send, and once to a 72 by 64 gray image for the old fingerprint. This adds a third draw, from the same photo, on the same canvas.

- Long side **200 pixels**. The other side follows the photo's shape. We scale up or down so the long side is exactly 200.
- Smoothing is on, at high quality (`imageSmoothingEnabled`, `imageSmoothingQuality = "high"`).
- From those pixels the phone builds the record below. The server never decodes a photo. There is no image library on the server, and we are not adding one. The phone already has the pixels.

Before any corners are taken, the phone finds the card from its edges. A raw card is about 2.5 by 3.5. A slab, case included, is about 3 by 5.3. All four sides have to be edges, so a strip of the label or a row of keys does not win. The search allows some tilt. It steps in from the edges it found, then turns the crop upright (long side vertical) so a sideways photo and a straight one compare the same way. A hand can cover part of one side. If no card-shaped rectangle is there, there is no record. A miss is fine. Building the record is wrapped so a failure cannot drop the photo or the fingerprint.

The record, from the card only:

1. A gray copy of the cropped card.
2. Up to **200 corners** (FAST) on that crop, at three scales (and about 20% closer and farther).
3. A **256-bit** descriptor on each corner (rotated BRIEF). The gray image is blurred a little first.
4. A **16 by 16 color grid of the cropped card** (RGB, 768 bytes). Not of the desk.

The old 64-bit fingerprint is still of the whole photo, and is unchanged.

The scan screen is owned by other open pull requests, so this change does not edit it. Two things it already does carry the new record:

- The JPEG it already uploads gets a short comment holding the record, so our server can read it. That comment is removed before the picture-match service is called. The service gets the same JPEG the phone drew, with nothing added.
- When the collector confirms, the screen already posts the confirmation object built for that photo's fingerprint. We attach the record to that object.

If the phone cannot build a record, it sends the fingerprint only, as today.

## What the server stores

On `public.scan_feedback`, three new columns, all nullable. Existing rows are not rewritten. The old `image_hash` column stays.

| Column | Type | What it is |
| --- | --- | --- |
| `photo_features` | `bytea` | The corners. See the byte layout. At most 7,606 bytes. |
| `photo_color` | `bytea` | The 16 by 16 RGB grid. Exactly 768 bytes. |
| `feature_version` | `smallint` | `1` for this layout. Null when there is no record. |

All three are null, or all three are set. A row that fails the shape check is saved without the record (the confirmed card and the fingerprint still save).

### Byte layout (version 1)

Little-endian.

`photo_features`:

- `uint16` width, `uint16` height, `uint16` count
- then `count` corners, 38 bytes each:
  - `uint16` x, `uint16` y (pixels on the thumbnail)
  - `uint16` angle (0 to 65535 once around the circle)
  - 32 bytes, the descriptor

Count is 12 to 200. Fewer than 12 corners is not stored (the fingerprint still is).

`photo_color`: 16 rows of 16 cells, each cell 3 bytes RGB, the average of that cell of the thumbnail. 768 bytes.

### How big it is

A full record is 7,606 + 768 + 2 = **8,376 bytes**. Call it **8.4 KB** per confirmation. Postgres stores values this size beside the row; the extra overhead is small next to the 8.4 KB, on the order of a few hundred bytes. The budget below uses 8.4 KB so it is not optimistic.

The database plan in use is Supabase's Free plan: **500 MB** for the database (about **42 MB** used today) and **1 GB** of file storage.

| Featured confirmations | Just the records | Database, with today's 42 MB |
| --- | --- | --- |
| 1,000 | 8.4 MB | about 50 MB of 500 MB |
| 10,000 | 84 MB | about 126 MB |
| 20,000 (the cap) | 168 MB | about 210 MB |
| 50,000, if there were no cap | 419 MB | about 461 MB, near the line |
| 100,000, if there were no cap | 838 MB | over 500 MB |

File storage stays unused by this. We never store the photo. The 1 GB file allowance is untouched.

### The cap

Two limits, enforced in the database when a row with a record is inserted. They clear the record only. They never delete the row and never change the confirmed card or the fingerprint.

- **3 records per confirmed card.** The card is the player, the year, the set, the card number, and the parallel. A silver and a base of the same number each get their own 3, because they are different cards and different prices. A 4th confirmation of that same card clears the record on the oldest of the four.
- **20,000 records in the whole table.** Past that, the oldest records are cleared.

20,000 times 8.4 KB is about 168 MB of records. With the 42 MB already used, the database sits near 210 MB of 500 MB. There is room left for everything else.

Concurrent confirms can briefly go a few rows past a cap. The next insert pulls it back.

### Paid cost

None. No new service, no stored photo file, no extra call to Trawl or to the picture-match service. A memory hit is the point: it avoids a picture-match call. The cap keeps the bytes inside the database plan we already have, so this does not create an ongoing paid cost. Applying the migration does not, by itself, add a bill.

## What the server compares

Pure TypeScript, no new packages. The same code runs in the eval script.

0. **The card, first.** Sobel edges on all three color channels. A coarse pass every 9°, then a fine pass around the **top three** angles, because the strongest first guess can be the desk. A candidate has to be near 2.5:3.5 or 3:5.3. Thinner than about half that shape is rejected. A blank slab label is rejected too: its inside is one flat color. Each of the four sides is measured on its own. Three have to be one continuous line. The photo cutting a side off does not count as a gap. If a bright frame inside the card wins, and a slightly larger box surrounds it on every side, we step out to that outer edge. The crop is rotated by the card's own angle, not only by a quarter turn, then set so the long side is vertical. The photo's own border is rejected. No rectangle we trust: the photo has no record, and it cannot match one.
1. **FAST-9** corners on the cropped card, and on that crop resized about 20% up and 20% down. A pixel is a corner when 9 pixels in a row on the radius-3 circle are all brighter, or all darker, than the center by 20. The 200 we keep are the strongest across those three scales.
2. **Orientation** is the brightness centroid of a radius-15 patch on a lightly blurred copy.
3. **BRIEF**, 256 bits. The 256 pairs are fixed, from seed `0x5A1B10D`. Each pair is rotated by the corner's angle.
4. **Match.** Hamming distance. A corner matches when its best distance is strictly under 0.8 times the second best.
5. **RANSAC** fits a similarity: rotation, scale, and shift. Inliers land within **3 pixels**. The score is the inlier count.
6. **The card's own color, as a second check.** The outer rim of the 16 by 16 grid is skipped, which is where slab glare sits. Each color channel of the middle is scaled so its average is the same. That drops overall brightness and a warm or cool cast. A printed color that changes across the card stays, so a different card still disagrees. The compare tries each quarter turn. Color never creates a match. A second look at the inlier box uses the same scales and can still refuse a look-alike.

### The line we ship

Open beats wrong. The first run of this code on the 71 photos, before the card was cropped out, was **3 of 6 same-card matches and 3 wrong matches**:

| Pair | What they are | Inliers | Color |
| --- | --- | --- | --- |
| c063 vs c065 | Philon gold vs Philon New School Green Rainbow | 35 | 0.67 |
| c063 vs c066 | Philon gold vs Anthony Richardson slab | 30 | 0.89 |
| c065 vs c066 | the green insert vs the slab | 36 | 1.63 |

The corners and the color check were landing on the shared desk, keyboard and hand. That run is not good enough, and the migration must not be applied on it.

The next run, at `7c8ab1d7`, cropped by the color of the photo's corners. Wrong matches fell to **0**, and so did same-card matches: **0 of 6**. `SAME_LOW` 0, `DIFFERENT_HIGH` 15, `MARGIN` **-15**. The finder skipped 33 of 71 photos, including every photo of the love pair (c005/c022), the Nabers pair (c019/c021), and the Philon gold trio (c062/c063/c069). The Jordan pair (c023/c032) lined up at 40 inliers and was refused because the color score was 15.12. Those crops were dark and still held the slab edge and the desk. c066 still held a hand and the keyboard. c002 still held purple background. That crop is not good enough either.

The run at `d4a6683b` still had **0** wrong matches and **2 of 6** same-card matches (love and Nabers). `SAME_LOW` 4, `DIFFERENT_HIGH` 32, `MARGIN` **-28**. One Jordan crop was the slab label and a sliver of the card. Several Philon crops stayed tilted, with the keyboard, the desk, or a hand inside, because only the best first angle was refined and a sideways crop was only turned by 90°. Some crops were zoomed into part of the card. Philon look-alikes reached 29 to 32 points, and their color (13.6 to 17.6) overlapped the same-card pairs (14.5 to 16.3), so the color limit cannot separate them. The color limit stays at 4.5. Color can only refuse a match.

This change rejects a flat label, refines the top three angles and rotates by the card's own tilt, and steps out to the outer edge. The line is still **28 inliers**, and the card color must be **4.5 or under**. The 71-photo file is not in this workspace, so this version has not been scored on it. Run `npx tsx scripts/photo-memory-eval.ts thumbs-200.json` again. **Do not apply the migration unless `DIFFERENT_MATCHED` is 0 and at least 3 of 6 same-card pairs match.** A positive margin is the clear gap we want. A wrong match is not.

If two different confirmed cards both clear the line for one scan, we say nothing.

### Which rows a scan looks at

A scan never compares against the whole table.

1. The old fingerprint check runs first (`match_scan_feedback`, same distance as today). A near-identical photo still hits that and stops. That path is unchanged.
2. Otherwise we load featured rows only:
   - if the request includes the player read off the card (`player` on the identify form), the newest **80** featured rows for that player;
   - if it does not, the newest **80** featured rows overall.

The database function refuses a limit above 80, so a bug cannot widen it. The scan screen does not send the player yet (other pull requests own that screen), so the newest 80 is what runs. The player filter is already accepted for when the screen sends it. A card confirmed earlier than those 80 can still match on the old fingerprint when the new photo is nearly the same. A new angle of an older card starts matching once the read player is sent, or while that card is still inside the newest 80.

80 rows is the time budget. On the machine that ran the tests, finding one card took about 14ms, against about 9ms for the corner-color finder at `7c8ab1d7`, about 1.5 times. A weak line is dropped before its sides are measured. A corner is rejected before the full circle test when it cannot be one, and that does not change which corners are kept. Color is checked only after a pair has cleared the point line, because color can only refuse. The offline eval of every pair spreads that work across the cores. 32 drawn photos, 496 pairs, took 1.4 seconds there, and the scores matched the one-thread compare. Scaled to 71 photos and 2,485 pairs, that is about 4 seconds, against about 12 seconds on one core and the 14 to 20 seconds of the last real run. The 71 real photos were not in this workspace, so that figure is the drawing, not the eval. A scan of 80 candidates stays on one core and is a fraction of a second. A scan that finds nothing here continues to the picture service, then to the text reader, as today.

### If the migration is not applied

- Saving tries the new columns. If the database says they are not there, we save the fingerprint and the confirmed card exactly as today.
- The aligned lookup calls `list_scan_photo_memory`. If that function is not there, the error is ignored.
- The collector sees no error. The old fingerprint path is the one that runs.

## Tests

Unit tests in `lib/scan/photo-memory/photo-memory.test.ts`, on drawings made in the test (no real photos, no network):

- FAST finds the four corners of a bright square and finds nothing on a blank image.
- Packing a record and unpacking it returns the same bytes.
- The ratio test keeps a clear match and drops an ambiguous one.
- RANSAC recovers a known rotation, scale, and shift, and ignores outliers.
- A rotated, scaled, shifted copy of a drawn card matches. A different drawing does not. A recolored copy of the same drawing lines up and is then refused by the color of the card.
- Two different cards on the same drawn keyboard do not match. That is the desk failure from the 71 photos.
- The crop of a card on stripes, a card with a hand on one side, a slab tilted 12°, and a card turned sideways lands on the card. The sideways crop is portrait and matches the upright photo.
- A blank slab label shaped like a card is not the crop. The face under the label is.
- A card tilted 33° is straightened to its own edges. The angle agrees with that tilt.
- An inner printed border does not win when the outer edge of the card is there.
- Two different drawings in the same tan stay under the 28-point line. Color is not loosened.
- The same drawn card in a slab on that keyboard matches a tilted reshoot. A different card in a slab does not.
- A dim photo of the same card matches.
- A warm or cool photo of the same card, with a glare patch, matches. A different card in a similar tint does not.
- A hand covering one corner of the card still matches.
- Two different confirmed cards both lining up means no answer.
- The picture-match service is handed the original JPEG, with the record comment removed.
- A confirmation posted with a bad record still saves, without the record.
- A save that hits a database without the new columns retries without them.

`scripts/photo-memory-eval.ts` runs this same compare. A CI test runs it on a tiny synthetic set and requires zero wrong matches.

The scanner bake-off (`lib/scan/bakeoff.test.ts`) is run unchanged and must stay at 0 wrong. This change does not touch the text reader.

## Overlap with pull requests 463 to 471

463 is already on main (the shared comp cache). This branch starts after it and does not edit those files.

464, 465, 466, 467, 468, 469, 470, and 471 are still open and are expected to merge first. This change does not edit any file they edit:

- not `lib/scan/photo-hash.ts`, `lib/scan/photo-hash.test.ts`, or `lib/scan/picture.test.ts` (469)
- not `lib/scan/match.ts`, `lib/scan/version-list.ts`, `lib/scan/bakeoff.test.ts`, or `lib/cards/checklists.ts` (464, 468, 471)
- not `components/scan/` (465, 466, 467, 470)
- not `docs/scanner-audit.md` or `docs/pricing-deep-dive.md`

The fingerprint constant those pull requests tighten (6 bits down to 4) is read from `photo-hash.ts` and not copied here, so their change still applies when they merge.

## Files

- `lib/scan/photo-memory/` is the card crop, the compare, the record, the phone cache, and the save/lookup helpers.
- `lib/scan/photo-prep-browser.ts` draws the 200px thumbnail and attaches the record.
- `lib/scan/picture-step.ts` adds the record to the confirmation the screen already posts.
- `lib/scan/picture.ts` and `lib/scan/picture-respond.ts` accept and check the record.
- `lib/scan/picture-server.ts` stores it and runs the aligned lookup, and falls back when the columns or the function are missing.
- `supabase/migrations/20261216143000_scan_feedback_photo_memory.sql` is the unapplied migration.
- `scripts/photo-memory-eval.ts` is the offline eval.
