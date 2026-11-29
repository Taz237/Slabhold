import Link from "next/link";
import { Camera } from "lucide-react";

export const FIRST_CARD_WELCOME_COPY = {
  line: "Your collection starts with one card.",
  scan: "Scan a card",
} as const;

/** Collection with no cards: one friendly line and Scan. Nothing else to do here yet. */
export function FirstCardWelcome() {
  return (
    <div data-slot="first-card-welcome" className="px-6 py-14 text-center">
      <p className="text-17 font-semibold tracking-tight">{FIRST_CARD_WELCOME_COPY.line}</p>
      <Link
        href="/scan"
        className="mt-5 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-violet-600 px-6 text-15 font-semibold text-white transition-colors duration-150 hover:bg-violet-500 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none"
      >
        <Camera aria-hidden className="h-5 w-5" />
        {FIRST_CARD_WELCOME_COPY.scan}
      </Link>
    </div>
  );
}
