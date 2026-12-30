"use client";

import { ChevronRight } from "lucide-react";
import { CardTile, SetAndGrade } from "@/components/card-tile";
import { canonicalParallelName } from "@/lib/cards/parallels";
import { tidyName } from "@/lib/cards/tidy-name";
import { EAGER_TILES, gradeText, tileAccessibleName, tileKind, tilePriceSlot, yearSetLine } from "@/lib/collection/grid";
import type { PublicCard } from "@/lib/social/types";
import { userHref } from "@/lib/social/user-href";

/** Your own card opens its card page. Anyone else's opens their profile card. */
export function postCardHref({
  cardId,
  username,
  owned,
}: {
  cardId: string;
  username: string;
  owned: boolean;
}): string {
  return owned ? `/cards/${cardId}` : `${userHref(username)}/cards/${encodeURIComponent(cardId)}`;
}

/** Centered at 68% with a cap, so the card reads without taking over the feed. */
const POST_TILE_FRAME = "isolate mx-auto mt-3 w-[68%] max-w-[300px] big:w-full";

/** "$874 · Oct 31" is a price and the day it sold. Everything else is one piece. */
export function splitTilePrice(text: string): { price: string; day: string | null } {
  const dated = /^(\$[\d,.]+) · (.+)$/.exec(text);
  return dated ? { price: dated[1], day: dated[2] } : { price: text, day: null };
}

/** What the name and set lines leave out: "Silver", "#12". */
export function postCardFacts(card: PublicCard): string[] {
  const parallel = canonicalParallelName(card.setBrand, card.parallel ?? "").trim();
  const number = card.cardNumber.trim();
  return [
    /^base$/i.test(parallel) ? "" : parallel,
    number && number !== "—" ? `#${number}` : "",
  ].filter(Boolean);
}

/**
 * The card's label on a post: name, year, set and grade, then the price in its own
 * strip. Purple marks a real price and nothing else on the plate. With no
 * sales the strip holds the card's own details, never "No sales yet": the card
 * page says that once. The strip is as tall while the price loads and for
 * every answer, so the post never jumps.
 */
function PostCaption({
  card,
  priceLabel,
  pending,
  salesLine,
}: {
  card: PublicCard;
  priceLabel: string | null;
  pending: boolean;
  salesLine?: string | null;
}) {
  const slot = tilePriceSlot(priceLabel);
  const grade = gradeText(card);
  const priced = !pending && !slot.muted && slot.text.includes("$");
  const { price, day } = splitTilePrice(slot.text);
  const sales = [salesLine, day].filter(Boolean).join(" · ");
  const facts = !pending && slot.muted ? postCardFacts(card).join(" · ") || "View card" : null;
  return (
    <div
      data-post-caption=""
      className="relative mt-2 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900"
    >
      <div className="px-2.5 pt-2.5 pb-3">
        <div className="flex min-w-0 items-start gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 text-17 leading-[1.375rem] font-semibold break-words">
            {tidyName(card.playerName)}
          </p>
          {card.isRookie ? (
            <span className="mt-0.5 shrink-0 rounded bg-zinc-100 px-1 text-12 leading-[1.125rem] font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
              RC
            </span>
          ) : null}
        </div>
        <p className={`mt-0.5 ${grade ? "line-clamp-3" : "line-clamp-2"} text-13 leading-[1.125rem] break-words text-zinc-500 dark:text-zinc-400`}>
          <SetAndGrade line={yearSetLine(card)} grade={grade} />
        </p>
      </div>
      <div
        data-price-strip={priced ? "price" : facts ? "facts" : "none"}
        className={`flex min-h-11 flex-wrap items-center justify-between gap-x-2 border-t px-2.5 py-2 ${
          priced
            ? "border-violet-600/15 bg-violet-600/[0.08] dark:border-violet-400/20 dark:bg-violet-600/20"
            : "border-zinc-200 dark:border-white/10"
        }`}
      >
        {pending ? (
          <span className="skeleton-shimmer h-5 w-20 rounded" aria-hidden />
        ) : priced ? (
          <p
            data-price=""
            className="text-xl leading-7 font-semibold text-violet-700 tabular-nums dark:text-violet-300"
          >
            {price}
          </p>
        ) : facts ? (
          <>
            <p className="line-clamp-1 min-w-0 flex-1 text-13 leading-5 break-words text-zinc-600 dark:text-zinc-300">{facts}</p>
            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
          </>
        ) : (
          <p data-no-value="" className="text-13 leading-5 text-zinc-500 dark:text-zinc-400">
            {slot.text}
          </p>
        )}
        {priced && sales ? (
          <p data-tile-sales="" className="text-12 leading-4 text-zinc-600 tabular-nums dark:text-zinc-300">
            {sales}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The card on a post: a Collection tile, centered, so it doesn't take over the feed. */
export function PostCardTile({
  card,
  href,
  priceText,
  priceName,
  salesLine,
  eager = false,
}: {
  card: PublicCard;
  href: string;
  /** "…" while the value loads. */
  priceText: string | null;
  /** The price in full, for the accessible name, when the tile shows a short form. */
  priceName?: string | null;
  /** "5 sales" under the price (fix 10). Left out, no line. */
  salesLine?: string | null;
  /** On the first screen: drawn from the server HTML and fetched at once. */
  eager?: boolean;
}) {
  const pending = priceText === "…";
  const label = pending ? null : priceText;
  return (
    <CardTile
      as="div"
      card={card}
      href={href}
      // Feed tiles load lazily, except a first-screen one.
      index={eager ? 0 : EAGER_TILES}
      prefetch={false}
      sizes="300px"
      // A raw card fits its photo, with no empty band above it. A graded card's photo can be
      // slab-tall, so its height is held and the feed never moves when it loads.
      artFit={tileKind(card) === "slab" ? "tile" : "hug"}
      caption={<PostCaption card={card} priceLabel={label} pending={pending} salesLine={salesLine} />}
      ariaLabel={tileAccessibleName(card, pending || tilePriceSlot(label).muted ? null : (priceName ?? label))}
      priceLabel={null}
      className={POST_TILE_FRAME}
    />
  );
}
