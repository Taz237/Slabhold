/**
 * The scanner's ways in: the flag, the links and their copy. Kept free of the
 * card readers so Add card doesn't load them just to show a button.
 */

/**
 * The scanner, off unless exactly "1". NEXT_PUBLIC_ so the entry points can
 * read it; Next inlines it at build, so a toggle needs a redeploy.
 */
export function scannerEnabled(
  env: { NEXT_PUBLIC_SCANNER?: string } = { NEXT_PUBLIC_SCANNER: process.env.NEXT_PUBLIC_SCANNER },
): boolean {
  return env.NEXT_PUBLIC_SCANNER === "1";
}

export const HUB_COPY = {
  /** The one Scan screen: a headline, one short line, one button. */
  title: "Scan",
  line: "See what it sold for.",
  scan: "Scan a card",
  library: "Choose a photo",
  typeIt: "Type it instead",
  readerSoon: "Card reading is coming to the iPhone app. For now, snap a photo and find the card by name.",
  scannerDown: "The scanner couldn't start. Choose a photo or type the card in.",
  readFailed: "We couldn't read that one. Try again with the card flat and in good light.",
  cameraOff: "Camera is off for Slabhold",
  cameraOffBody: "Turn the camera on in Settings to scan. You can still choose a photo or type it in.",
  cameraOffManual: "To scan, open the Settings app, tap Slabhold and turn on Camera. You can still choose a photo or type it in.",
  openSettings: "Open Settings",
  addEntry: "Scan a card",
  addEntryBody: "Point your camera at a card or slab",
} as const;

/** "Scan a card" at the top of Add card, when the scanner is on. */
export function addCardScanHref(enabled: boolean): string | null {
  return enabled ? "/scan" : null;
}
