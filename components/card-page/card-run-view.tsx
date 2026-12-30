"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import { CardThumb } from "@/components/card-thumb";
import { CopiedToast, useShare } from "@/components/share-button";
import { useSocial } from "@/components/social-provider";
import { RUN_COPY, runHeadline, runShareText } from "@/lib/cards/print-run-copy";
import { runForViewer, type CardRun } from "@/lib/cards/print-run";
import { runHref } from "@/lib/cards/run-link";

/**
 * The Run: a numbered card's whole print run as a sheet of card-shaped slots. The copies collectors
 * show here fill theirs; the rest wait with their number on. The sheet is a picture of the list
 * under it, so the list carries the links and the words.
 */
export function CardRunView({ run: loaded }: { run: CardRun }) {
  const { blockedIds } = useSocial();
  const run = useMemo(() => runForViewer(loaded, blockedIds), [blockedIds, loaded]);
  const here = run.copies.find((copy) => copy.here) ?? null;
  const photos = useMemo(() => new Map(run.copies.map((copy) => [copy.cardId, copy])), [run]);
  const { copied, share } = useShare(
    runHref(run.username, run.cardId),
    run.title,
    runShareText({ title: run.title, run: run.run, serialNo: here?.serialNo ?? null, found: run.found, copies: run.copies.length }),
  );
  return (
    <div className="space-y-6" data-card-run="">
      {here ? (
        <Link
          href={here.href}
          data-nav-back=""
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {here.label}
        </Link>
      ) : null}
      <header>
        <p className="truncate text-13 leading-5 text-zinc-500 dark:text-zinc-400">{run.detail}</p>
        <h1 className="text-[1.75rem] leading-9 font-semibold tracking-tight text-balance">{run.title}</h1>
        <p className="mt-1 text-15 text-zinc-600 tabular-nums dark:text-zinc-300">{runHeadline(run.found, run.run, run.copies.length)}</p>
      </header>

      {run.slots.length > 0 ? (
        <div aria-hidden="true" className="grid grid-cols-10 gap-1 sm:grid-cols-[repeat(15,minmax(0,1fr))]">
          {run.slots.map((slot) => {
            const copy = slot.cardId ? photos.get(slot.cardId) : undefined;
            return (
              <div
                key={slot.no}
                className={`relative grid aspect-[5/7] place-items-center overflow-hidden rounded-[4px] font-mono text-11 tabular-nums ${
                  copy
                    ? `bg-violet-600 text-white ${copy.here ? "ring-2 ring-violet-600 ring-offset-2 ring-offset-[#f4f4f5] dark:ring-[#A78BFA] dark:ring-offset-zinc-950" : ""}`
                    : "border border-zinc-200 text-zinc-400 dark:border-white/10 dark:text-zinc-600"
                }`}
              >
                {slot.no}
                {copy?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={copy.imageUrl} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full bg-zinc-900 object-contain" />
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={(event) => void share(event)}
          className="tap min-h-11 flex-1 rounded-full bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-700"
        >
          Share the run
        </button>
        <Link
          href="/scan"
          className="tap inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-zinc-300 px-5 text-center text-sm font-semibold dark:border-white/20"
        >
          {RUN_COPY.add}
        </Link>
      </div>
      {copied ? <CopiedToast /> : null}

      <section>
        <h2 className="text-xl font-semibold tracking-tight">{RUN_COPY.otherCopies}</h2>
        <ul className="mt-2">
          {run.copies.map((copy) => (
            <li key={copy.cardId} className="border-b border-zinc-200 last:border-b-0 dark:border-white/10">
              <Link href={copy.href} className="flex min-h-[4.5rem] items-center gap-3">
                <CardThumb card={{ playerName: run.title, photoDataUrl: copy.imageUrl, accent: "#7C3AED" }} className="h-14 w-10 shrink-0 rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-15 font-semibold">{copy.displayName}</span>
                  <span className="block truncate text-sm text-zinc-500">
                    {[copy.grade, copy.here ? RUN_COPY.yours : "", copy.serialNo == null ? RUN_COPY.noNumber : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-sm tabular-nums">{copy.label}</span>
              </Link>
            </li>
          ))}
        </ul>
        {run.copies.length === 1 && run.run > 1 ? <p className="py-4 text-sm text-zinc-500">{RUN_COPY.oneOnly}</p> : null}
      </section>
    </div>
  );
}
