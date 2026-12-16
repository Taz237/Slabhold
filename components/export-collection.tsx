"use client";

import { useContext, useState } from "react";
import { Download } from "lucide-react";
import { CollectionContext, COLLECTION_LOAD_ERROR } from "@/components/collection-provider";
import { buildCollectionCsv, EMPTY_COLLECTION_EXPORT } from "@/lib/collection/export-csv";
import { deliverCollectionFile, valuesForExport } from "@/lib/collection/export-file";

/**
 * On Collecting settings: a spreadsheet of this collector's own cards.
 * An empty collection says so, and does not save an empty file.
 */
export function ExportCollection() {
  const collection = useContext(CollectionContext);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = !collection?.ready;

  async function onExport() {
    if (!collection?.ready || busy) return;
    if (collection.loadFailed && collection.cards.length === 0) {
      setNote(COLLECTION_LOAD_ERROR);
      return;
    }
    if (collection.cards.length === 0) {
      setNote(EMPTY_COLLECTION_EXPORT);
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const values = await valuesForExport(collection.cards);
      const file = buildCollectionCsv(
        collection.cards.map((card) => ({ card, value: values.get(card.id) ?? null })),
        new Date(),
      );
      if (!file) {
        setNote(EMPTY_COLLECTION_EXPORT);
        return;
      }
      await deliverCollectionFile(file);
    } catch {
      setNote("Couldn't export your collection");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 border-t border-zinc-200 pt-6 dark:border-white/10" aria-labelledby="export-collection-heading">
      <h2 id="export-collection-heading" className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
        Export collection
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-5 text-zinc-500">
        A spreadsheet of the cards in your collection.
      </p>
      <button
        type="button"
        onClick={() => void onExport()}
        disabled={busy || waiting}
        aria-busy={busy || undefined}
        className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-zinc-300 px-5 text-sm font-semibold text-zinc-900 outline-none focus-visible:ring-2 focus-visible:ring-violet-600 disabled:opacity-50 dark:border-white/15 dark:text-zinc-100"
      >
        <Download aria-hidden className="h-4 w-4" strokeWidth={1.75} />
        {busy ? "Exporting" : "Export collection"}
      </button>
      {note ? (
        <p role="status" className="mt-3 text-sm text-zinc-500">
          {note}
        </p>
      ) : null}
    </section>
  );
}
