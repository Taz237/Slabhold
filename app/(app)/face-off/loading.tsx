import { StageSkeleton } from "@/components/face-off/run";

/** The tabs, the pips and two cards in place, so nothing moves when the pair lands. */
export default function FaceOffLoading() {
  return (
    <div aria-busy="true" aria-label="Loading Face-off">
      <div className="-mt-3 mb-4 h-11 border-b border-zinc-200 dark:border-white/10" />
      <div className="mb-3 h-1" />
      <StageSkeleton />
    </div>
  );
}
