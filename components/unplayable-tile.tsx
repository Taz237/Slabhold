"use client";

import { useState } from "react";
import { VIDEO_UNPLAYABLE } from "@/lib/social/videos";

/** Shown in place of a clip this device can't play. Never a broken element. */
export function UnplayableTile({ poster, compact = false }: { poster?: string | null; compact?: boolean }) {
  const [posterOk, setPosterOk] = useState(Boolean(poster));
  return (
    <span
      data-video-unplayable=""
      role="img"
      aria-label={VIDEO_UNPLAYABLE}
      className="relative grid h-full w-full place-items-center overflow-hidden bg-[#18181B]"
    >
      {poster && posterOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={poster}
          alt=""
          onError={() => setPosterOk(false)}
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
      ) : null}
      <span className={`relative text-center font-medium text-white/85 ${compact ? "text-12" : "text-14"}`}>
        {VIDEO_UNPLAYABLE}
      </span>
    </span>
  );
}
