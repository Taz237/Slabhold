# Landing assets

## `hero-card.jpg`

The landing hero's card photo: a real card from a team member's collection,
used with their OK. 2025 Panini Mosaic Jaxson Dart, Orange, 091/199, in a
one-touch. 774x1200 JPEG, no filters. If the file is missing the hero shows
no photo.

## `puka-nacua-psa10-slab.webp`

The slab beside the hero card: a team member's own 2023 Donruss Optic Puka
Nacua Stars #238, PSA GEM MT 10, used with their OK. 720x1209 transparent
WebP, about 146 KB, added as supplied: don't re-encode, crop or frame it. If
the file is missing the hero shows the card alone.

## `app-store-badge.svg`

Apple's official "Download on the App Store" badge (US English, black), saved
unchanged from developer.apple.com. Don't recolor, redraw or crop it.

## `screens/`

The real iPhone screenshot slots for signed-out Home. See
`screens/README.md` for every slot and its exact file name. An empty slot
shows nothing.

## The link preview image

The home Open Graph and Twitter image (`components/og-home.tsx`) draws the
logo and the headline beside `hero-card.jpg` and the slab. Its renderer can't
read WebP, so it uses `assets/og/home-slab.png`: the same slab photo, only
resized to 320px wide and saved as PNG. If the slab photo changes, remake that
copy. If a photo is missing, the plain headline image is served instead.

## `avatars/`

Eight fictional, AI-generated demo personas and `personas.md` (handles,
names, bios), added unchanged from the design team's zip. No screen draws them right now: the intro slide that showed them is gone.
If they come back, always label them as sample accounts and never link them
to a profile. The landing page shows none of them: real cards and real pulls
only.

## Rules for anything in this folder

- Real things only. The landing timeline shows real public posts with
  their handle, read on the server. Nothing here stands in for a person.
- No team, league or NFL logos added to captures, avatars or art. A real
  card photo shows whatever is printed on the card.
- No generated pictures of the app, and no demo data on the landing page:
  real screenshots of the current app only.
- No "free" in text drawn inside an image.

## PR screenshots

PR screenshots never go in this folder, so they are never served.
