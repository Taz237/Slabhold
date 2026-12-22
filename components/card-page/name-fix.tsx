"use client";

import { NAME_FIX_COPY, suggestedPlayer } from "@/lib/cards/name-fix";
import { usePlayerDirectory } from "@/lib/players/use-directory";

/**
 * On the owner's card page, under a name with scan leftovers in it: one tap renames the card to the
 * player it spells out, or opens the editor when it doesn't name one. Its own chunk, so the player
 * list only loads for a card that needs it.
 */
export function NameFix({ name, card, onRename, onEdit }: { name: string; card: { setBrand: string; parallel: string }; onRename: (player: string) => void; onEdit: () => void }) {
  const { players, status } = usePlayerDirectory();
  const player = suggestedPlayer(name, players, card);
  if (status === "loading") return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl bg-amber-500/10 py-1 pr-2 pl-4 text-sm leading-5 text-amber-900 dark:text-amber-200">
      <p className="py-2">{NAME_FIX_COPY.looksWrong}</p>
      <button
        type="button"
        onClick={() => (player ? onRename(player) : onEdit())}
        className="min-h-11 rounded-full px-3 font-semibold underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
      >
        {player ? NAME_FIX_COPY.rename(player) : NAME_FIX_COPY.fix}
      </button>
    </div>
  );
}
