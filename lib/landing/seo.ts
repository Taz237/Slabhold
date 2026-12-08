/** Signed-out Home's title and description: the page, Open Graph and Twitter all say the same. */
export const LANDING_TITLE = "Slabhold: the sports card timeline, collection and scanner";

export const LANDING_DESCRIPTION =
  "Talk cards with collectors, show off your collection, and see what cards really sold for. Scan a card or slab to add it.";

/** Alt text for the share image (components/og-home.tsx): what it says and the two real cards it shows. */
export const HOME_OG_ALT =
  "Slabhold: The sports card timeline. Post your cards. Talk cards with collectors. Beside it, a Jaxson Dart rookie card in a one-touch case and a PSA 10 Puka Nacua slab.";

const LANDING_IMAGE = { width: 1200, height: 630, alt: HOME_OG_ALT } as const;

/**
 * A page that sets its own openGraph or twitter replaces the root layout's
 * whole object, file-based images included. So the share image is named here,
 * and both landing routes use these two as they are.
 */
export const LANDING_OPEN_GRAPH = {
  title: LANDING_TITLE,
  description: LANDING_DESCRIPTION,
  siteName: "Slabhold",
  type: "website",
  images: [{ url: "/opengraph-image", ...LANDING_IMAGE }],
} as const;

export const LANDING_TWITTER = {
  card: "summary_large_image",
  title: LANDING_TITLE,
  description: LANDING_DESCRIPTION,
  images: [{ url: "/twitter-image", ...LANDING_IMAGE }],
} as const;
