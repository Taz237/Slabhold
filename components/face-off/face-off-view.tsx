"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { Play } from "@/components/face-off/play";
import { FOCUS, SECONDARY } from "@/components/face-off/stage";
import { FACE_OFF_PATH, type FaceOffDay } from "@/lib/face-off/game";
import { haptic } from "@/lib/ios/haptics";

const Waiting = () => <div aria-busy="true" className="skeleton-shimmer h-72 rounded-2xl" />;
const Boards = dynamic(() => import("@/components/face-off/boards").then((mod) => mod.Boards), { ssr: false, loading: Waiting });
const Wall = dynamic(() => import("@/components/face-off/wall").then((mod) => mod.Wall), { ssr: false, loading: Waiting });

const TABS = [
  { id: "play", label: "Play" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "cards", label: "All cards" },
] as const;
export type FaceOffTab = (typeof TABS)[number]["id"];

export function parseFaceOffTab(value: unknown): FaceOffTab {
  return TABS.find((tab) => tab.id === value)?.id ?? "play";
}

export function FaceOffView({ initial, initialTab }: { initial: FaceOffDay | null; initialTab: FaceOffTab }) {
  const [tab, setTab] = useState(initialTab);
  const go = useCallback((next: FaceOffTab) => {
    haptic("select");
    setTab(next);
    window.scrollTo?.({ top: 0 });
    try {
      window.history.replaceState(window.history.state, "", next === "play" ? FACE_OFF_PATH : `${FACE_OFF_PATH}?tab=${next}`);
    } catch {
      // Some webviews refuse replaceState. The tab still switches.
    }
  }, []);

  return (
    <div data-face-off="">
      <h1 className="sr-only">Face-off</h1>
      <div role="tablist" aria-label="Face-off" className="-mt-3 mb-4 flex justify-center gap-6 border-b border-zinc-200 dark:border-white/10">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`face-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`face-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onKeyDown={(event) => {
              const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              const to = TABS[(TABS.indexOf(item) + step + TABS.length) % TABS.length].id;
              go(to);
              document.getElementById(`face-tab-${to}`)?.focus();
            }}
            onClick={() => tab !== item.id && go(item.id)}
            className={`relative min-h-11 rounded text-15 font-semibold ${FOCUS} ${tab === item.id ? "" : "text-zinc-500 dark:text-zinc-400"}`}
          >
            {item.label}
            {tab === item.id ? <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-violet-600" /> : null}
          </button>
        ))}
      </div>
      {/* The game keeps its place while you look at the other tabs. */}
      <div role="tabpanel" id="face-panel-play" aria-labelledby="face-tab-play" hidden={tab !== "play"} className="mx-auto max-w-2xl">
        {initial ? (
          <Play initial={initial} active={tab === "play"} onBoards={() => go("leaderboard")} />
        ) : (
          <div className="py-16 text-center">
            <p className="text-15 font-semibold">Couldn&apos;t load Face-off</p>
            <p className="mt-1 text-13 text-zinc-600 dark:text-zinc-400">Check your connection and try again.</p>
            <button type="button" onClick={() => window.location.reload()} className={`${SECONDARY} mt-4`}>
              Try again
            </button>
          </div>
        )}
      </div>
      {tab === "leaderboard" ? (
        <div role="tabpanel" id="face-panel-leaderboard" aria-labelledby="face-tab-leaderboard">
          <Boards onPlay={() => go("play")} />
        </div>
      ) : null}
      {tab === "cards" ? (
        <div role="tabpanel" id="face-panel-cards" aria-labelledby="face-tab-cards">
          <Wall />
        </div>
      ) : null}
    </div>
  );
}
