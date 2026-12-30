"use client";

import Image from "next/image";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { FollowButton } from "@/components/follow-button";
import { photoSource } from "@/lib/collection/grid";
import type { SuggestionCard } from "@/lib/onboarding/suggestion-cards";
import type { ServerSuggestion } from "@/lib/social/suggestion-order";

export type SetupPerson = Omit<ServerSuggestion, "score">;

/** A collector to follow, with a few of their real cards: people pick by what's in the collection. */
export function SuggestionRow({ person, cards }: { person: SetupPerson; cards: readonly SuggestionCard[] }) {
  return (
    <li className="py-4">
      <div className="flex items-center gap-3">
        <Avatar name={person.displayName} image={person.avatarUrl} accent={person.accent || "#7C3AED"} expandable={false} className="h-12 w-12 text-sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-15 font-semibold">{person.displayName}</p>
          <p className="truncate text-sm text-zinc-500">{person.reason || `@${person.username}`}</p>
        </div>
        <FollowButton userId={person.userId} />
      </div>
      {cards.length > 0 ? (
        <div aria-hidden className="mt-3 grid grid-cols-4 gap-2 pl-15" data-suggestion-cards="">
          {cards.map((card) => (
            <CardPeek key={card.id} src={card.imageUrl} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** One small card. A photo that won't load leaves its quiet frame, never a broken image. */
function CardPeek({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const source = photoSource(src);
  return (
    <span className="relative block aspect-[5/7] overflow-hidden rounded-md bg-zinc-200 dark:bg-white/10">
      {failed || source.kind === "none" ? null : source.kind === "optimized" ? (
        <Image src={source.src} alt="" fill sizes="80px" quality={75} loading="lazy" onError={() => setFailed(true)} className="object-contain" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={source.src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-contain" />
      )}
    </span>
  );
}
