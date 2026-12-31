"use client";

import { PrimaryButton, QuietButton, focusRing } from "@/components/add-card/flow-ui";
import { ScanSteps, useScanSteps, type CompLookup } from "@/components/scan/comp-sheet";
import { useState } from "react";
import { MissFinder, type FindCards } from "@/components/scan/miss-finder";
import { PickCard } from "@/components/scan/pick-card";
import { RevealCard, SheetFrame, FlipStep } from "@/components/scan/sheet-parts";
import type { ProductParallel } from "@/lib/cards/product-data";
import type { SoldsState } from "@/lib/scan/comp";
import { CONFIRM_COPY } from "@/lib/scan/confirm";
import type { ScanMatch } from "@/lib/scan/match";
import type { ScanSureHow } from "@/lib/scan/scan-sure";
import { EMPTY_MISS_READ, MISS_COPY, hasMissRead, type MissRead } from "@/lib/scan/miss-finder";
import { NOT_THIS_COPY } from "@/lib/scan/not-this-card";
import { REVEAL_COPY, scanStepTitle, type RevealRead, type ScanStep } from "@/lib/scan/reveal";

export type ConfirmSheetState =
  /** read: what the phone's own read gave so far, shown under the card as each field is known. */
  | { kind: "matching"; read?: RevealRead; /** What the scan is doing now, for the title. */ step?: ScanStep }
  /** "Flip it over": the front alone couldn't pin the year, set or card #. Its read waits here. */
  | { kind: "back"; matches: ScanMatch[] }
  /**
   * solds: the top card's last eBay solds, looked up after the card is read.
   * photoVersion: the version the photo check picked for the top card (lib/scan/ai-check.ts). Only
   * ever one of the versions the picker shows, and only while the check is switched on.
   */
  | { kind: "ready"; matches: ScanMatch[]; solds?: SoldsState; photoVersion?: ProductParallel; how?: ScanSureHow }
  /** unpinned: what we found conflicts with the card's back, so nothing is shown ("We couldn't pin this one down"). */
  | {
      kind: "none";
      offline?: boolean;
      unpinned?: boolean;
      /**
       * Only the player was read: their real cards to pick from (checklists, and what other
       * collectors picked for the same read). Choices, never an answer: nothing is preselected.
       */
      closest?: {
        player: string;
        cards: ScanMatch[];
        confirmed: boolean[];
        /** The year and set, when they were read and only the card # is open. With the set open: the card #, when it read. */
        read?: string;
        /** The set is what's open: one row per set that fits, each with its set name. */
        open?: "set";
        /**
         * The picture match's guesses (up to 5), which may name different players: a list to tap
         * with "None of these" under it, which goes on with the scan as the card's text reads.
         */
        guess?: true;
        /** "Not this card?" on the result: the list is a correction, nothing is pre-picked. */
        correct?: true;
      };
      /**
       * What the scan did read (player, year, set, card #): chips to fix, and the words "Find your
       * card" opens with. Left out or empty with no choices: "Couldn't read this one".
       */
      read?: MissRead;
    };

type Props = {
  /** The cropped scan. Null shows a designed placeholder. */
  photo: string | null;
  /** The back's photo, when the camera took the back too: the reveal card turns to it. */
  backPhoto?: string | null;
  /** Sold prices for another parallel or grade on the price screen. None: they show as unavailable. */
  lookup?: CompLookup;
  state: ConfirmSheetState;
  /**
   * The picked card with its parallel and grade from the price screen: "Add to collection".
   * save: nothing is left to ask (Add card saves on open). Otherwise Add card opens on what's missing.
   */
  onConfirm: (match: ScanMatch, options: { save: boolean }) => void;
  /** None of these, or no match: the guided Add card with the photo. */
  onStepByStep: () => void;
  onRetake: () => void;
  /** "Is this Sapphire?": read the card again as its Sapphire Edition and look its sales up. */
  onSapphire?: () => void;
  /** "Which version?": read the slab again as the version picked and look that version's sales up. */
  onVersion?: (version: string, rows: ScanMatch[]) => void;
  /** "Which grader?": read the slab again with the grader (or the grade) picked and look its sales up. */
  onGrade?: (grade: string) => void;
  /** "Scan the back" on the Flip it over step. */
  onScanBack?: () => void;
  /** "Skip" on the Flip it over step: go on with the front as read. */
  onSkipBack?: () => void;
  /** A card picked from the closest choices: the scan is read again as that card. */
  onPickClosest?: (index: number) => void;
  /** "None of these" under the picture match's guesses: go on with the scan as its text reads. */
  onNoneOfThese?: () => void;
  /** "Find your card": the catalog search. None (a preview with no search): the miss keeps "Add it step by step". */
  onFind?: FindCards;
  /** One tap on a search result: add that card. */
  onAddFound?: (match: ScanMatch) => void;
  /** "Not this card?" on Your card: open the pick list and the search. */
  onNotThis?: () => void;
  onClose: () => void;
};

/** Without a lookup (tests, previews), another parallel's prices say they're unavailable. */
const NO_LOOKUP: CompLookup = async () => ({ status: "unavailable" });

/**
 * Scan to add. The reveal over the camera: the collector's own photos turn while the card is read,
 * its fields filling in as each is found, then "Pick your card" lists the top matches. One tap
 * opens that card's price screen, Quick Comp style, with a big Add to collection.
 */
/** The line over the choices: what was read, and what is still open. */
export function closestBodyOf(closest: { player: string; read?: string; open?: "set"; guess?: true; correct?: true }): string {
  if (closest.correct) return NOT_THIS_COPY.body;
  if (closest.guess) return CONFIRM_COPY.guessBody;
  if (closest.open === "set") return closest.read ? `We read ${closest.player}, ${closest.read}, ${CONFIRM_COPY.closestSetBody}` : `We read ${closest.player}, ${CONFIRM_COPY.closestSetBody}`;
  return closest.read ? `We read ${closest.player}, ${closest.read}, ${CONFIRM_COPY.closestNumberBody}` : `We read ${closest.player}, ${CONFIRM_COPY.closestBody}`;
}

/** The list's name, and the notes over its rows: what other collectors picked, and a Hoops or Bowman row kept last. */
function closestListProps(closest: { cards: ScanMatch[]; confirmed: boolean[]; open?: "set"; guess?: true }) {
  return {
    label: closest.guess ? CONFIRM_COPY.guessList : closest.open === "set" ? CONFIRM_COPY.closestSetList : CONFIRM_COPY.closestList,
    notes: closest.confirmed.map((yes) => (yes ? CONFIRM_COPY.closestConfirmed : null)),
    quiet: closest.cards.map((card) => (card.otherBrand ? CONFIRM_COPY.otherBrand : null)),
  };
}

export function ConfirmSheet({ photo, backPhoto = null, lookup = NO_LOOKUP, state, onConfirm, onStepByStep, onRetake, onSapphire, onVersion, onGrade, onScanBack, onSkipBack, onPickClosest, onNoneOfThese, onFind, onAddFound, onNotThis, onClose }: Props) {
  const steps = useScanSteps(state);
  // "Search" on the no-read screen: the finder opens with empty chips and the keyboard up.
  const [searchingOn, setSearchingOn] = useState<ConfirmSheetState | null>(null);
  // Only for the scan it was tapped on: the next scan starts from its own read.
  const searching = searchingOn === state;
  const none = state.kind === "none" ? state : null;
  const choices = Boolean(none?.closest?.cards.length && onPickClosest);
  // The picture match's guesses: the list and "None of these". The search comes after, if they tap it.
  const guess = Boolean(choices && none?.closest?.guess && onNoneOfThese);
  const finder = Boolean(none && !none.offline && onFind && onAddFound) && !guess;
  // Nothing was read and nothing can be offered: one calm line, Scan again and Search.
  const noRead = Boolean(none && finder && !choices && !none.unpinned && !hasMissRead(none.read) && !searching);
  const title =
    state.kind === "none"
      ? state.unpinned
        ? CONFIRM_COPY.unpinnedTitle
        : choices
          ? CONFIRM_COPY.closestTitle
          : noRead
            ? MISS_COPY.noReadTitle
            : finder
              ? MISS_COPY.unsureTitle
              : CONFIRM_COPY.noMatchTitle
      : steps.view === "list"
        ? REVEAL_COPY.pickTitle
        : steps.view === "card"
          ? REVEAL_COPY.yourCard
          : state.kind === "matching"
            ? scanStepTitle(state.step)
            : // Read. Its sales are still on the way, or it is just landing.
              state.kind === "ready" && state.solds?.status === "looking"
              ? scanStepTitle("sales")
              : REVEAL_COPY.found;
  return (
    <SheetFrame title={title} busy={state.kind === "matching"} variant="scene" onClose={onClose}>
      {state.kind === "matching" || state.kind === "ready" ? (
        <ScanSteps
          state={state}
          steps={steps}
          photo={photo}
          backPhoto={backPhoto}
          lookup={lookup}
          onAdd={onConfirm}
          onScanAnother={onRetake}
          onSearch={onStepByStep}
          onSapphire={onSapphire}
          onVersion={onVersion}
          onGrade={onGrade}
          onNotThis={onNotThis}
        />
      ) : null}
      {state.kind === "back" || (none && (choices || noRead || !finder)) ? <RevealCard photo={photo} /> : null}
      {state.kind === "back" ? <FlipStep match={state.matches[0]} onScanBack={onScanBack ?? onRetake} onSkip={onSkipBack ?? onClose} /> : null}
      {none && noRead ? (
        <div className="space-y-5" data-miss="no-read">
          <p className="mx-auto max-w-xs text-center text-15 leading-6 text-zinc-700 dark:text-zinc-300">{MISS_COPY.noRead}</p>
          <div className="flex gap-3">
            <button type="button" onClick={() => setSearchingOn(state)} className={secondButton}>
              {MISS_COPY.search}
            </button>
            <PrimaryButton onClick={onRetake} className="flex-1">
              {MISS_COPY.scanAgain}
            </PrimaryButton>
          </div>
        </div>
      ) : null}
      {none && !noRead && finder ? (
        <div className="space-y-6">
          {none.unpinned ? <p className="text-center text-sm leading-5 text-zinc-600 dark:text-zinc-400">{CONFIRM_COPY.unpinnedBody}</p> : null}
          {/* Suggestions stay on top. They are choices to tap, never an answer. */}
          {choices && none.closest ? (
            <PickCard
              matches={none.closest.cards}
              onPick={onPickClosest!}
              photo={photo}
              choices
              body={closestBodyOf(none.closest)}
              {...closestListProps(none.closest)}
            />
          ) : null}
          <MissFinder
            read={none.read ?? EMPTY_MISS_READ}
            photo={choices ? undefined : photo}
            find={onFind!}
            onAdd={onAddFound!}
            heading={choices ? MISS_COPY.notThere : MISS_COPY.finderTitle}
            focusSearch={searching}
          />
          <div className="flex items-center justify-center gap-2 border-t border-zinc-200 pt-3 dark:border-white/10">
            <QuietButton onClick={onStepByStep}>{CONFIRM_COPY.stepByStep}</QuietButton>
            <span aria-hidden className="text-zinc-300 dark:text-white/20">
              ·
            </span>
            <QuietButton onClick={onRetake}>{MISS_COPY.scanAgain}</QuietButton>
          </div>
        </div>
      ) : null}
      {none && guess && none.closest ? (
        <div className="space-y-6" data-guess="list">
          <PickCard matches={none.closest.cards} onPick={onPickClosest!} photo={photo} choices body={closestBodyOf(none.closest)} {...closestListProps(none.closest)} />
          <div className="flex">
            <button type="button" onClick={onNoneOfThese} className={secondButton}>
              {CONFIRM_COPY.noneOfThese}
            </button>
          </div>
          <div className="flex justify-center">
            <QuietButton onClick={onRetake}>{MISS_COPY.scanAgain}</QuietButton>
          </div>
        </div>
      ) : null}
      {none && !finder && !guess ? (
        choices && none.closest ? (
          <div className="space-y-6">
            <PickCard
              matches={none.closest.cards}
              onPick={onPickClosest!}
              photo={photo}
              choices
              body={closestBodyOf(none.closest)}
              {...closestListProps(none.closest)}
            />
            <PrimaryButton onClick={onStepByStep}>{CONFIRM_COPY.stepByStep}</PrimaryButton>
            <div className="flex justify-center">
              <QuietButton onClick={onRetake}>{CONFIRM_COPY.retake}</QuietButton>
            </div>
          </div>
        ) : (
          <NoMatch offline={Boolean(none.offline)} unpinned={Boolean(none.unpinned)} onStepByStep={onStepByStep} onRetake={onRetake} />
        )
      ) : null}
    </SheetFrame>
  );
}

const secondButton = `inline-flex min-h-12 flex-1 items-center justify-center rounded-full border border-zinc-300 px-6 text-sm font-semibold text-zinc-900 transition-colors duration-150 hover:bg-zinc-100 dark:border-white/20 dark:text-zinc-50 dark:hover:bg-white/10 ${focusRing}`;

function NoMatch({
  offline,
  unpinned,
  onStepByStep,
  onRetake,
}: {
  offline: boolean;
  unpinned: boolean;
  onStepByStep: () => void;
  onRetake: () => void;
}) {
  return (
    <div className="space-y-6">
      <p className="text-center text-sm leading-5 text-zinc-600 dark:text-zinc-400">
        {offline ? CONFIRM_COPY.offlineBody : unpinned ? CONFIRM_COPY.unpinnedBody : CONFIRM_COPY.noMatchBody}
      </p>
      <PrimaryButton onClick={onStepByStep}>{unpinned ? CONFIRM_COPY.search : CONFIRM_COPY.stepByStep}</PrimaryButton>
      <div className="flex justify-center">
        <QuietButton onClick={onRetake}>{CONFIRM_COPY.retake}</QuietButton>
      </div>
    </div>
  );
}
