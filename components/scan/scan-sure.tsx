"use client";

import { useId, useState } from "react";
import { focusRing } from "@/components/add-card/flow-ui";
import { LISTING_COPY, ListingThumb } from "@/components/scan/listing-photo";
import { safeListingPhoto } from "@/lib/scan/listing-photo";
import type { ScanSure } from "@/lib/scan/scan-sure";
import type { ScanMatch } from "@/lib/scan/match";

/**
 * The quiet "how sure" words under the card's name. One tap opens the one-line reason.
 * The card photo stays the bright thing. These words stay in the same ink as the rest of the sheet.
 */
export function ScanSureLabel({ sure }: { sure: ScanSure }) {
  const [open, setOpen] = useState(false);
  const whyId = useId();
  return (
    <div data-slot="scan-sure" className="mt-3 flex flex-col items-center">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={whyId}
        onClick={() => setOpen((now) => !now)}
        className={`inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-zinc-600 transition-colors duration-150 hover:bg-zinc-900/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.06] ${focusRing}`}
      >
        {sure.label}
      </button>
      {open ? (
        <p id={whyId} data-slot="scan-sure-why" className="max-w-xs text-center text-sm leading-5 text-zinc-500 dark:text-zinc-400">
          {sure.why}
        </p>
      ) : null}
    </div>
  );
}

/**
 * In place of a value, when the label is "Not sure". The same words as the listing compare,
 * and the listing photo when this card has one. Never a dollar.
 */
export function HeldValue({ match, photo }: { match: ScanMatch; photo: string | null }) {
  if (!safeListingPhoto(match.listing)) {
    return (
      <p data-slot="compare-instead" className="text-sm font-medium text-violet-700 dark:text-[#A78BFA]">
        {LISTING_COPY.compare}
      </p>
    );
  }
  return (
    <div data-slot="compare-instead">
      <ListingThumb match={match} scan={photo} label />
    </div>
  );
}
