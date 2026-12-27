"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Hourglass } from "lucide-react";
import { rowsWithVersion, sameCardRow, versionReadKey } from "@/lib/scan/version-reread";
import { Chip, PrimaryButton, QuietButton, SectionLabel } from "@/components/add-card/flow-ui";
import { RAW_GRADE } from "@/lib/card-options";
import { VersionAsk, closestFirst } from "@/components/scan/version-ask";
import { ASK_CHIPS_MAX, fitsAnswers, type AskAnswers } from "@/lib/scan/version-ask";
import { MoveArrow } from "@/components/move-arrow";
import type { ConfirmSheetState } from "@/components/scan/confirm-sheet";
import { PriceMemory, PriceWaiting, RollingPrice } from "@/components/rolling-price";
import { SalesDots } from "@/components/scan/sales-dots";
import {
  CardHero,
  CardPhoto,
  CHIP_PICK,
  ChipRow,
  FlipStep,
  HERO_MAX_PX,
  HERO_TOP_PX,
  OtherMatches,
  SetNotes,
  withSoldGroups,
  ParallelStrip,
  SheetFrame,
  SplitGroups,
  OtherGroups,
  skeletonBar,
} from "@/components/scan/sheet-parts";
import { MOVE_PILL } from "@/lib/chart/theme";
import { money } from "@/lib/format";
import { soldBeside } from "@/lib/value/last-sold-place";
import { QUICK_GRADES } from "@/lib/quick-comp/grades";
import { quickCompLimitMessage } from "@/lib/quick-comp/respond";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { updatedCredit } from "@/lib/scan/updated-at";
import {
  COMP_COPY,
  compIdentityFromMatch,
  compQueryString,
  EXACT_PICK_PARAM,
  scanCompGrade,
  scanSaleSpanLabel,
  type ScanCompResult,
  type SoldsState,
} from "@/lib/scan/comp";
import { CONFIRM_COPY, GRADER_CHOICES, confirmMatch, gradeNumberChoices, initialChoice, matchesKey, promoteMatch, readyToSave, versionLabel, type ParallelPick } from "@/lib/scan/confirm";
import type { ScanEstimate } from "@/lib/scan/estimate";
import type { ScanGrade, ScanMatch } from "@/lib/scan/match";
import type { ProductParallel } from "@/lib/cards/product-data";
import { isUnnamedRunLabel } from "@/lib/scan/scan-sales";
import { versionChoicesFor, versionFromSerial, versionRows } from "@/lib/scan/version-list";
import { REVEAL_COPY, REVEAL_FINAL_SWEEP_MS, REVEAL_LAND_MS, REVEAL_REDUCED_MS, landingDelayMs, matchIsSure, revealFields, revealFieldsFromRead } from "@/lib/scan/reveal";
import { haptic } from "@/lib/ios/haptics";
import { HIT_COPY, hitFor, hitPlan, type Hit, type HitPlan } from "@/lib/scan/hit";
import { firstHitPending, hitRevealsOn, markFirstHit, recordLateHit, recordScan, reducedMotion, webglAvailable } from "@/lib/scan/hit-store";
import { HitReplay, HitReveal, HitRow } from "@/components/scan/hit-reveal";
import { NOT_THIS_COPY } from "@/lib/scan/not-this-card";
import { matchWithChosenGrade, notSureVersion, QUICK_ADD_COPY } from "@/lib/scan/quick-add";
import { certEntryOpen } from "@/lib/scan/type-cert";
import { TypeCert } from "@/components/scan/type-cert";
import { PickCard } from "@/components/scan/pick-card";
import { HeldValue } from "@/components/scan/scan-sure";
import { compPricedAsValue, holdCardValue, scanSure, sureCardFrom, type ScanSureHow } from "@/lib/scan/scan-sure";
import { RevealFields, RevealSpinCard, type RevealLanding } from "@/components/scan/scan-reveal";

/**
 * Sold prices for another parallel or grade on this sheet. GET /api/scan/comp
 * in the app: saved sales, plus the scan's own live search again (query). `exact`: the collector
 * picked this parallel on a raw card, so it is searched for by name, once, shared for 6 hours.
 */
export type CompLookup = (
  identity: QuickCompIdentity,
  options?: { serialRun?: number | null; query?: string | readonly string[] | null; exact?: boolean },
) => Promise<ScanCompResult>;

type Props = {
  photo: string | null;
  /** The back's photo, when the camera took the back too: the reveal card turns to it. */
  backPhoto?: string | null;
  state: ConfirmSheetState;
  lookup: CompLookup;
  /** Add to collection: the match with the picked parallel. save when nothing is left to ask. */
  onAdd: (match: ScanMatch, options: { save: boolean }) => void;
  onScanAnother: () => void;
  /** None of these: type the card into Quick Comp instead. */
  onSearch: () => void;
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
  onClose: () => void;
};

/**
 * Scan to comp: a price check, nothing gets added. The card shows as soon as
 * it's read, then its last eBay solds fill in (one live search per scan, or
 * sales we already have). A different parallel, grade or card is one tap, and
 * its prices load in place from the same search. No sales is said plainly.
 */
export function CompSheet({ photo, backPhoto = null, state, lookup, onAdd, onScanAnother, onSearch, onSapphire, onVersion, onGrade, onScanBack, onSkipBack, onClose }: Props) {
  const steps = useScanSteps(state);
  const title = state.kind === "none" ? CONFIRM_COPY.noMatchTitle : steps.view === "list" ? REVEAL_COPY.pickTitle : COMP_COPY.title;
  return (
    <SheetFrame title={title} busy={state.kind === "matching"} onClose={onClose}>
      {state.kind === "back" ? (
        <div className="space-y-6">
          <div className="flex justify-center">
            <CardPhoto photo={photo} name="this card" />
          </div>
          <FlipStep match={state.matches[0]} onScanBack={onScanBack ?? onScanAnother} onSkip={onSkipBack ?? onClose} />
        </div>
      ) : null}
      {state.kind === "none" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-[80px_1fr] items-center gap-4">
            <CardPhoto photo={photo} name="this card" />
            <p className="text-sm leading-5 text-zinc-600 dark:text-zinc-400">
              {state.offline ? CONFIRM_COPY.offlineBody : CONFIRM_COPY.noMatchBody}
            </p>
          </div>
          <PrimaryButton onClick={onSearch}>{COMP_COPY.search}</PrimaryButton>
          <div className="flex justify-center">
            <QuietButton onClick={onScanAnother}>{CONFIRM_COPY.retake}</QuietButton>
          </div>
        </div>
      ) : null}
      {state.kind === "matching" || state.kind === "ready" ? (
        <ScanSteps
          state={state}
          steps={steps}
          photo={photo}
          backPhoto={backPhoto}
          lookup={lookup}
          onAdd={onAdd}
          onScanAnother={onScanAnother}
          onSearch={onSearch}
          onSapphire={onSapphire}
          onVersion={onVersion}
          onGrade={onGrade}
        />
      ) : null}
    </SheetFrame>
  );
}

/**
 * Under "No sales yet": what last year's same card sold for, for other players. Set apart by a
 * rule and its own label, in the muted value style (never the big price), so it can't be read as
 * this card's value.
 */
function SimilarEstimate({ estimate }: { estimate: ScanEstimate }) {
  return (
    <section data-slot="similar-estimate" aria-label={COMP_COPY.estimate} className="mt-4 border-t border-zinc-200 pt-4 dark:border-white/10">
      <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">{COMP_COPY.estimate}</p>
      <p className="mt-1 font-mono text-xl leading-7 font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
        <span className="sr-only">About </span>
        <span aria-hidden>~</span>
        {dollars(estimate.medianCents)}
      </p>
      <p className="mt-1 text-sm leading-5 text-zinc-600 tabular-nums dark:text-zinc-400">
        {estimate.lowCents !== estimate.highCents
          ? `${COMP_COPY.estimateRange} ${dollars(estimate.lowCents)} and ${dollars(estimate.highCents)} · `
          : ""}
        {estimate.nSales} sales of {estimate.basis}
      </p>
      <p className="mt-4 text-13 font-medium text-zinc-500 dark:text-zinc-400">{COMP_COPY.estimateExamples}</p>
      <ul className="mt-1 divide-y divide-zinc-200 dark:divide-white/10">
        {estimate.examples.map((sale, index) => (
          <li key={`${sale.player}-${index}`} className="flex min-h-10 items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {sale.player}
              <span className="text-zinc-500 dark:text-zinc-400"> · {saleDay(sale.soldAt)}</span>
            </span>
            <span className="shrink-0 font-mono font-medium tabular-nums">{dollars(sale.priceCents)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs leading-4 text-zinc-500 dark:text-zinc-400">
        {COMP_COPY.estimateNote} {COMP_COPY.credit}
      </p>
    </section>
  );
}


/** The collector's own answers and pick on one card. */
export type KeptPick = { pick: ParallelPick; answers: AskAnswers };

/** A long row of chips: the picked one moves to the front, so it is never off screen. */
function pickedInView<T extends { name: string }>(options: T[], pick: ParallelPick): T[] {
  const at = pick ? options.findIndex((option) => option.name === pick.name) : -1;
  return at > 1 ? [options[at], ...options.slice(0, at), ...options.slice(at + 1)] : options;
}

function gradeChoices(scanned: string | null): string[] {
  if (scanned == null) return [...QUICK_GRADES];
  const presets: string[] = [...QUICK_GRADES];
  return presets.includes(scanned) ? presets : [scanned, ...presets];
}

/**
 * The price screen for one card, Quick Comp style: its value from recent sold prices, its parallel
 * and grade one tap each, and a big Add to collection. `scanMatch` is the card the scan's own live
 * search priced (the top match as it arrived): its sales only ever show for that card.
 * With `onBack` (the card was picked from "Pick your card"), the way out is back to the list.
 */
export function CardPrice({
  photo,
  matches,
  scanMatch = matches[0],
  solds,
  lookup,
  onAdd,
  onScanAnother,
  onSearch,
  onSapphire,
  onVersion,
  onGrade,
  onBack,
  onNotThis,
  photoVersion,
  arrive = false,
  hit = null,
  how = null,
  kept = null,
  onKeep,
}: {
  /** What the collector already said or picked on this card, before its sales came in and the sheet started over. */
  kept?: KeptPick | null;
  onKeep?: (next: KeptPick) => void;
  /**
   * The version the photo check picked for this card (lib/scan/ai-check.ts). It is picked exactly
   * as a tap on its row would pick it, once, and only while the collector hasn't picked.
   */
  photoVersion?: ProductParallel;
  /** The scan was a big hit: its row, and a tap on the photo, replay and share it. */
  hit?: { hit: Hit; onReplay: () => void; onShare: () => void; /** Its sale came in after the sheet was up: the row lights once. */ glow?: boolean } | null;
  /** The reveal's card just landed in the photo's slot: everything else comes up under it, as one piece. */
  arrive?: boolean;
  photo: string | null;
  matches: ScanMatch[];
  scanMatch?: ScanMatch;
  solds?: SoldsState;
  lookup: CompLookup;
  onAdd: Props["onAdd"];
  onScanAnother: () => void;
  onSearch: () => void;
  onSapphire?: () => void;
  onVersion?: (version: string, rows: ScanMatch[]) => void;
  onGrade?: (grade: string) => void;
  onBack?: () => void;
  /** "Not this card?": the pick list and the search. */
  onNotThis?: () => void;
  /** Where this card came from. Null: the sheet doesn't say how sure (older previews). */
  how?: ScanSureHow | null;
}) {
  const [rows, setRows] = useState(matches);
  const top = rows[0];
  /** A cert the collector typed, with the grader and grade they picked. */
  const [typed, setTyped] = useState<ScanGrade | null>(null);
  const shown = top && typed ? { ...top, grade: typed } : top;
  // A read serial that exactly one checklist version fits picks it; anything less stays open.
  // What the collector already said stands: a parallel the sales name never lands over it.
  const [pick, setPick] = useState<ParallelPick>(() => (kept && !top?.grade ? kept.pick : top ? (initialChoice(top) ?? versionFromSerial(top)) : null));
  // "Is it numbered?", then "What color is it?": the answers so far.
  const [answers, setAnswers] = useState<AskAnswers>(kept?.answers ?? {});
  // Null: a slab whose grader or grade wasn't read. It is asked ("Which grader?"), and nothing is
  // priced or added until the collector says. Never a raw card's prices for a slab.
  const [grade, setGrade] = useState<string | null>(() => (top ? scanCompGrade(top) : "Raw"));
  const gradeAsk = Boolean(top) && grade == null;
  // The grader read (or was picked) and the number didn't: a label cut off. "Which grade?".
  const graderKnown = Boolean(top?.grade?.company);
  // Every card, parallel and grade looked up on this sheet, so switching back is instant.
  const [results, setResults] = useState<ReadonlyMap<string, ScanCompResult>>(new Map());

  const target = useMemo(
    () => (top ? compIdentityFromMatch({ ...top, parallel: pick?.name ?? "" }, grade) : null),
    [top, pick, grade],
  );
  const serialRun = pick?.serialRun ?? top?.serialRun ?? null;
  // A numbered card, an autograph and a named variation are never Base: with the parallel open, nothing reads as Base.
  // A slab waiting on its version ("Which version?") is never shown as Base: nothing is priced until the pick.
  const awaitingVersion = solds?.status === "done" && solds.comp.status === "version";
  // Never a silent Base: with the version neither read off the card nor picked, nothing is priced.
  // "Which version?" asks, with the card's real parallels (or Base alone, to say so in one tap).
  const versionOpen = !pick;
  // A raw card settled as Base by its era alone: "Something else" is the one tap that says it
  // isn't Base. Its Base price goes, Base stays a tap away, and Add card asks for the version.
  const eraBase = top?.parallelSource === "era";
  const [elsewhere, setElsewhere] = useState(false);
  const deferred = eraBase && elsewhere && !pick;
  const assumedBase = false;
  // Set when Add was tapped before the version: the button says so instead of guessing.
  const [addError, setAddError] = useState<string | null>(null);
  // Add was tapped: the button's success moment plays, then the add goes on. "saved": the card is
  // saved on the spot, so the button says so. "next": Add card asks what's missing, so it never says "Added".
  const [added, setAdded] = useState<"saved" | "next" | null>(null);
  const addTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (addTimer.current != null) window.clearTimeout(addTimer.current);
    },
    [],
  );
  const key = target ? compQueryString(target.identity, serialRun) : "";
  // The card the live search priced: the top match as it arrived, with its own parallel and grade.
  const [scanKey] = useState(() => {
    const first = scanMatch ? compIdentityFromMatch({ ...scanMatch, parallel: initialChoice(scanMatch)?.name ?? "" }, scanCompGrade(scanMatch)) : null;
    return first ? compQueryString(first.identity, scanMatch?.serialRun ?? null) : "";
  });
  // Every search the scan ran, so another parallel or grade is filtered from the same sales the scan counted.
  const query = solds?.status === "done" ? (solds.queries?.length ? solds.queries : solds.query) : null;
  // The collector tapped this parallel on a raw card (a slab is read again instead, below): it is
  // searched for by name. Never while the card itself isn't sure: its price stays hidden then.
  const [tapped, setTapped] = useState(() => Boolean(kept?.pick) && !top?.grade);
  const exact = tapped && Boolean(pick) && pick?.name.toLowerCase() !== "base" && grade === RAW_GRADE && !shown?.grade?.company && !(how && top && holdCardValue(scanSure(sureCardFrom(top, pick), how).label));
  // The scan's own search is still running: the pick waits for it, so the two are read together, once.
  const waiting = exact && solds?.status === "looking";
  const looking = (solds?.status === "looking" && key === scanKey) || waiting;
  // Try again on the scan's own card looks it up again instead of reusing the scan's answer.
  const [retriedScan, setRetriedScan] = useState(false);
  const fromScan = solds?.status === "done" && key === scanKey && !retriedScan ? solds.comp : undefined;

  // The version the collector picked (on any row they promoted): the scan is read again with it as
  // the label's own line, and its sales load. A row's own parallel, set by promoting it, is not a pick.
  // After a read, another version reads again, and any tap after a failed read tries again.
  const [picked, setPicked] = useState(false);
  const [taps, setTaps] = useState(0);
  const readKey = versionReadKey(solds, pick, picked, taps);
  // The photo check's pick arrives after the sheet is up. It lands once, as a tap on its row would,
  // and never over a version the collector (or the card's own print) already settled.
  const [photoSeen, setPhotoSeen] = useState<ProductParallel | undefined>(undefined);
  if (photoVersion !== photoSeen) {
    setPhotoSeen(photoVersion);
    if (photoVersion && top && !pick && !picked && grade != null && sameCardRow(top, scanMatch) && versionChoicesFor(top).some((option) => option.name === photoVersion.name) && fitsAnswers(versionRows(versionChoicesFor(top), top, undefined).rows, answers, photoVersion.name)) {
      setPick({ name: photoVersion.name, serialRun: photoVersion.serialRun });
      setPicked(true);
      setTapped(true);
      setTaps((count) => count + 1);
    }
  }
  // An exact search's answer is kept apart from the same card looked up without one.
  const resultKey = exact ? `${key}${EXACT_PICK_PARAM}` : key;
  // One request per exact pick, even if it is tapped again before the first one answers.
  const asking = useRef(new Map<string, Promise<ScanCompResult>>());
  // Each tap is read once, even if the sheet re-renders before the read starts.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!readKey || !pick || !onVersion || asked.current === readKey) return;
    asked.current = readKey;
    onVersion(pick.name, rowsWithVersion(rows, pick, rows[0]?.serialNo ?? ""));
  }, [readKey, pick, rows, onVersion]);
  // A slab read as one version: the sheet's sales are that version's. Another pick waits for its
  // own read, never a cached lookup. A grade change on the same version looks up as before.
  const versionRead = solds?.status === "done" && Boolean(solds.version) && Boolean(onVersion);
  const versionPending = versionRead && solds?.status === "done" && pick?.name !== solds.version;

  useEffect(() => {
    if (!target || versionOpen || results.has(resultKey) || looking || fromScan || awaitingVersion || versionPending) return;
    let live = true;
    const store = (result: ScanCompResult) => {
      // An exact search is paid for: its answer is kept even if they moved on to another version.
      if (live || exact) setResults((prev) => new Map(prev).set(resultKey, result));
    };
    const request = (exact && asking.current.get(resultKey)) || lookup(target.identity, { serialRun, query, ...(exact ? { exact } : {}) });
    if (exact) {
      asking.current.set(resultKey, request);
      const settled = () => void asking.current.delete(resultKey);
      request.then(settled, settled);
    }
    request.then(store, () => store({ status: "unavailable" }));
    return () => {
      live = false;
    };
  }, [awaitingVersion, exact, fromScan, looking, lookup, query, resultKey, results, serialRun, target, versionOpen, versionPending]);

  if (!top) return null;

  function promote(index: number) {
    const next = promoteMatch(rows, index);
    setRows(next);
    setPick(initialChoice(next[0]));
    setGrade(scanCompGrade(next[0]));
    // A cert typed for the card on screen does not belong to the one just picked.
    setTyped(null);
    setPicked(false);
    setTapped(false);
    setElsewhere(false);
    setAnswers({});
  }

  // Said or picked on this card: kept with the scan, so a sheet that starts over for its sales goes on from here.
  const answer = (next: AskAnswers) => {
    setAnswers(next);
    onKeep?.({ pick: null, answers: next });
  };

  function retry() {
    // A slab's version read failed: read it again, never a cached lookup.
    if (versionRead && key === scanKey && pick && onVersion) {
      onVersion(pick.name, rowsWithVersion(rows, pick, rows[0]?.serialNo ?? ""));
      return;
    }
    if (key === scanKey) setRetriedScan(true);
    setResults((prev) => {
      const next = new Map(prev);
      next.delete(resultKey);
      return next;
    });
  }

  /**
   * One tap: the card as read, with the version picked. Never before the version: no silent Base.
   * The button shows its check with a short pop first, then the add goes on. No haptic here: a card
   * saved on the spot gets the hub's own "add" buzz, and one buzz is enough.
   * One add per sheet, however many taps.
   */
  function add() {
    if (added) return;
    if (grade == null) {
      setAddError(graderKnown ? QUICK_ADD_COPY.pickGradeFirst : QUICK_ADD_COPY.pickGraderFirst);
      return;
    }
    if (!pick && !deferred && !nothingToPick) {
      setAddError(QUICK_ADD_COPY.pickFirst);
      return;
    }
    // Nothing to pick: added as "Parallel (not sure)" with its run kept, never blocked and never Base.
    const card = shown ?? top;
    const result = nothingToPick ? { match: notSureVersion(card) } : confirmMatch(card, pick, card.serialNo);
    // A numbered card whose own number didn't read still adds: the number can be filled in later.
    const read = "match" in result ? result.match : pick ? { ...card, parallel: pick.name, serialRun: pick.serialRun, serialNo: "", sureness: { ...card.sureness, parallel: "sure" as const } } : card;
    // The grade the Grade chip shows is the grade saved: a slab set to Raw saves raw, and the reverse.
    const match = matchWithChosenGrade(read, grade);
    const save = readyToSave(match);
    setAdded(save ? "saved" : "next");
    addTimer.current = window.setTimeout(() => onAdd(match, { save }), reducedMotion() ? ADD_SUCCESS_REDUCED_MS : ADD_SUCCESS_MS);
  }

  // With the version open, only the sales the search split by parallel show (tap one to pick it);
  // anything else waits for the pick.
  // Sales named by the print run alone ("/299": a numbered card whose sales name no color) are this
  // card's too, and never called Base, so they show.
  const scanNamed =
    fromScan?.status === "split" || (fromScan?.status === "ok" && fromScan.parallel && isUnnamedRunLabel(fromScan.parallel)) ? fromScan : undefined;
  const result: ScanCompResult | undefined = versionOpen
    ? looking
      ? undefined
      : (scanNamed ?? { status: "version" })
    : key
      ? (fromScan ?? results.get(resultKey))
      : undefined;
  // No list of ours for this card: Base alone, to say it in one tap. Never on a card that can't be Base.
  const canBeBase = top.serialRun == null && !top.isAuto && !top.subset;
  // Every version on the checklist for this card (only those at its print run, once a serial is read).
  const listed = versionChoicesFor(top);
  const versionChoices = listed.length > 0 ? listed : canBeBase ? [{ name: "Base", serialRun: null }] : [];
  // "Pick your version": the whole list, one row each, while the version is open. The sales that
  // name a version sit on its row, so no box of sold groups stands in front of the list.
  const versionList = versionOpen && target ? versionRows(versionChoices, top, solds) : null;
  // "Something else" keeps the chips up (Base beside it), never a list of Base alone.
  const pickFromList = versionList != null && versionList.rows.length > 0 && !deferred;
  const stripOptions = withSoldGroups(versionChoices, solds, top.serialRun, assumedBase);
  // Nothing to pick: no list of ours for the set, and its sales name no version. Said plainly, and
  // Add still works (as "Parallel (not sure)"), never a blank row and a button that can't go on.
  const nothingToPick =
    versionOpen && !gradeAsk && !deferred && versionChoices.length === 0 && (versionList?.rows.length ?? 0) === 0 && stripOptions.length === 0;
  const sure = how && top ? scanSure(sureCardFrom(top, pick), how) : null;
  const holdValue = sure ? holdCardValue(sure.label) : false;
  const priced = holdValue && compPricedAsValue(result, fromScan && solds?.status === "done" ? (solds.similar?.estimate ?? null) : null);
  // "Type the version": Add card opens with the parallel open, the serial as read.
  const typeVersion = () => {
    if (added) return;
    const open = confirmMatch(top, null, top.serialNo);
    if ("match" in open) onAdd(matchWithChosenGrade(open.match, grade), { save: false });
  };
  const choose = (next: ParallelPick) => {
    setElsewhere(next === null);
    setPicked(next !== null);
    setTapped(next !== null);
    if (next) setTaps((count) => count + 1);
    onKeep?.({ pick: next, answers });
    setPick(next);
    setAddError(null);
  };

  // "Change version" on a long strip: back to the last question asked, or the first one.
  const reopen = () => {
    setPicked(false);
    setTapped(false);
    setPick(null);
    setAddError(null);
    onKeep?.({ pick: null, answers });
  };

  // "Which grader?" (or "Which grade?"): the scan is read again with the answer, as if the label
  // printed it, and that grade's sales are looked up. With no re-read (a preview), a whole grade
  // is kept on the sheet; half a grade never is.
  const chooseGrade = (choice: string) => {
    setAddError(null);
    const company = graderKnown ? (top.grade?.company ?? "") : choice;
    const number = graderKnown ? choice : (top.grade?.number ?? "");
    const whole = [company, number].filter(Boolean).join(" ");
    if (onGrade) onGrade(whole);
    else if (company && number) setGrade(whole);
  };

  // The hit is the scanned card's: another row promoted to the top doesn't carry it.
  const hitShown = Boolean(hit) && matchesKey([top]) === matchesKey([scanMatch]);

  return (
    // Every button clears the pinned Add bar when focus scrolls it into view.
    <div className={`space-y-6 [&_button]:scroll-mb-32 ${arrive ? SHEET_RISE_REST : ""}`} data-arrive={arrive ? "" : undefined}>
      <CardHero
        photo={photo}
        match={shown}
        rise={arrive ? SHEET_RISE : undefined}
        onPhotoTap={hitShown ? hit?.onReplay : undefined}
        photoTapLabel={HIT_COPY.replayCard}
        sure={sure}
      />
      {hitShown && hit ? <HitRow hit={hit.hit} match={scanMatch} onReplay={hit.onReplay} onShare={hit.onShare} glow={hit.glow} /> : null}
      <SetNotes match={top} onSapphire={matchesKey([top]) === matchesKey([scanMatch]) ? onSapphire : undefined} />

      {gradeAsk ? (
        <ValueCard state="grade" role="status" data-slot="pick-grade">
          <p className="text-sm font-medium">{graderKnown ? COMP_COPY.pickGrade : COMP_COPY.pickGrader}</p>
        </ValueCard>
      ) : pickFromList && versionList ? (
        <VersionAsk
          rows={versionList.rows}
          order={versionChoices.map((option) => option.name)}
          answers={answers}
          onAnswers={answer}
          onType={typeVersion}
          unnamed={versionList.unnamed}
          looking={looking}
          // An unnumbered card whose sales were all another parallel: said plainly, never a Base price.
          note={fromScan?.status === "split" && fromScan.missing ? COMP_COPY.noBase : null}
          insertName={top.insertName}
          hidePrices={holdValue}
          onChoose={choose}
        />
      ) : nothingToPick && target && result?.status === "version" ? (
        <ValueCard state="no-list" role="status" data-slot="no-version-list-value">
          <p className="text-sm font-medium">{COMP_COPY.noVersionList}</p>
        </ValueCard>
      ) : priced && top ? (
        <ValueCard state="compare" role="status">
          <HeldValue match={top} photo={photo} />
        </ValueCard>
      ) : target ? (
        <PriceMemory>
          <ValuePanel
            result={result}
            looking={looking}
            onRetry={retry}
            assumedBase={assumedBase}
            serialRun={serialRun}
            insertName={top.insertName}
            onPick={(label) => {
              setPick({ name: label, serialRun: top.serialRun });
              onKeep?.({ pick: { name: label, serialRun: top.serialRun }, answers });
              setTapped(true);
              setAddError(null);
            }}
            // Only beside the scan's own "No sales yet": another parallel or grade tapped has no estimate.
            estimate={fromScan && solds?.status === "done" ? (solds.similar?.estimate ?? null) : null}
          />
        </PriceMemory>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{top.playerName ? COMP_COPY.needYear : COMP_COPY.needPlayer}</p>
      )}

      {pickFromList || gradeAsk ? null : nothingToPick ? (
        <div data-slot="no-version-list">
          <SectionLabel>{CONFIRM_COPY.parallel}</SectionLabel>
          <p className="text-sm leading-5 text-zinc-600 text-pretty dark:text-zinc-400">{CONFIRM_COPY.noVersionList}</p>
          <QuietButton onClick={typeVersion} className="-ml-3 mt-1">
            {QUICK_ADD_COPY.typeVersion}
          </QuietButton>
        </div>
      ) : (
        <ParallelStrip
        options={pickedInView(closestFirst(stripOptions, versionRows(versionChoices, top, undefined).rows, answers), pick)}
        onChange={top.grade || eraBase || stripOptions.length <= ASK_CHIPS_MAX ? undefined : reopen}
        pick={pick}
        somethingElse={eraBase}
        deferred={deferred}
        insertName={top.insertName}
        hint={
          versionOpen
            ? CONFIRM_COPY.whichVersion
            : // The photo check picked it: said so, with the other versions one tap away.
              photoVersion && pick?.name === photoVersion.name
              ? COMP_COPY.matchedFromPhoto
            : top.parallelSource === "card" && pick?.name === top.parallel
              ? COMP_COPY.matchedFromPhoto
            : top.parallelSource === "sales" && pick?.name === top.parallel
              ? COMP_COPY.matchedFromSalesTap
            : top.parallelSource === "era" && pick?.name === top.parallel
              ? COMP_COPY.baseFromEra
              : // The chips offered are last year's parallels at this print run, not a read of this card.
                !pick && solds?.status === "done" && (solds.similar?.parallels.length ?? 0) > 0
                ? COMP_COPY.yearAgoParallels
                : null
        }
        onChoose={choose}
        />
      )}

      {gradeAsk ? (
        // One question at a time: the grader first, then the version.
        <div data-slot="grade-ask">
          <div className="flex items-baseline justify-between gap-3">
            <SectionLabel>{COMP_COPY.grade}</SectionLabel>
            <p className="mb-2 text-right text-13 text-zinc-500 dark:text-zinc-400">{graderKnown ? CONFIRM_COPY.whichGrade : CONFIRM_COPY.whichGrader}</p>
          </div>
          {/* The choices wrap instead of scrolling: "Not graded" is always on screen, never past the edge. */}
          <div role="group" aria-label={graderKnown ? CONFIRM_COPY.whichGrade : CONFIRM_COPY.whichGrader} className="flex flex-wrap gap-2 pt-1 pb-3">
            {(graderKnown ? gradeNumberChoices(top) : GRADER_CHOICES).map((choice) => (
              <Chip
                key={choice}
                selected={false}
                onClick={() => chooseGrade(choice)}
                aria-label={graderKnown ? `${top.grade?.company} ${choice}` : choice === "Other" ? CONFIRM_COPY.otherGrader : choice}
                className={`min-w-11 justify-center font-mono tabular-nums ${CHIP_PICK}`}
              >
                {choice}
              </Chip>
            ))}
            {/* The way out for a raw card in a tall holder the camera took for a slab. */}
            <Chip
              selected={false}
              onClick={() => {
                setAddError(null);
                setGrade("Raw");
              }}
              className={`font-mono ${CHIP_PICK}`}
            >
              {CONFIRM_COPY.notGraded}
            </Chip>
          </div>
        </div>
      ) : (
      <div>
        <SectionLabel>{COMP_COPY.grade}</SectionLabel>
        <ChipRow label={COMP_COPY.grade}>
          {gradeChoices(scanCompGrade(top) ?? grade).map((choice) => (
            <Chip
              key={choice}
              selected={grade === choice}
              onClick={() => setGrade(choice)}
              className={`shrink-0 snap-start font-mono tabular-nums ${CHIP_PICK}`}
            >
              {choice}
            </Chip>
          ))}
        </ChipRow>
      </div>
      )}

      {onBack ? null : <OtherMatches rows={rows} onPromote={promote} photo={photo} />}

      {top && certEntryOpen(top) && !typed ? (
        <TypeCert
          grade={top.grade}
          onSave={(next) => {
            setTyped(next);
            const label = scanCompGrade({ grade: next });
            if (label) setGrade(label);
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-x-1">
        {onNotThis ? (
          <>
            <QuietButton onClick={onNotThis}>{NOT_THIS_COPY.link}</QuietButton>
            <span aria-hidden className="text-zinc-300 dark:text-white/20">
              ·
            </span>
          </>
        ) : null}
        <QuietButton onClick={onScanAnother}>{COMP_COPY.next}</QuietButton>
        <span aria-hidden className="text-zinc-300 dark:text-white/20">
          ·
        </span>
        {onBack ? (
          <QuietButton onClick={onBack}>{REVEAL_COPY.pickAnother}</QuietButton>
        ) : (
          <QuietButton onClick={onSearch}>{CONFIRM_COPY.noneOfThese}</QuietButton>
        )}
      </div>

      {/* Pinned to the sheet's bottom, so the one big action is always in reach. -bottom-4 undoes the
          scroll area's own bottom padding, which sticky insets by: nothing shows under the bar. */}
      <div
        data-slot="add-bar"
        className="sticky -bottom-4 z-10 -mx-5 -mb-4 bg-gradient-to-t from-[var(--background)] from-70% to-transparent px-5 pt-6 pb-4"
      >
        {addError ? (
          <p id="scan-add-error" role="alert" className="mb-2 text-center text-sm text-rose-600 dark:text-rose-400">
            {addError}
          </p>
        ) : null}
        <PrimaryButton
          onClick={add}
          data-added={added ? "true" : undefined}
          aria-describedby={addError ? "scan-add-error" : undefined}
          // Dimmed while "Which grader?" is open. Still a real button: a tap says to pick the grader first.
          aria-disabled={gradeAsk ? true : undefined}
          className={`min-h-14 gap-2 text-15 transition-[transform,opacity] duration-150 ${
            gradeAsk ? "opacity-40" : "shadow-[0_12px_28px_-12px_rgba(124,58,237,0.7)]"
          } ${added ? ADD_POP : "motion-safe:active:scale-[0.98]"}`}
        >
          {added ? (
            <>
              <Check aria-hidden className="size-5 motion-safe:animate-[added-pop_420ms_cubic-bezier(0.34,1.56,0.64,1)_both]" strokeWidth={2.5} />
              {added === "saved" ? QUICK_ADD_COPY.added : QUICK_ADD_COPY.add}
            </>
          ) : (
            QUICK_ADD_COPY.add
          )}
        </PrimaryButton>
      </div>
    </div>
  );
}

/** Add's success moment: the check and the pop, then the add goes on. Short, never in the way. */
export const ADD_SUCCESS_MS = 360;
/** Reduced motion: no pop, the check alone, for a beat. */
export const ADD_SUCCESS_REDUCED_MS = 160;
/** The button swells a touch and settles. */
const ADD_POP = "motion-safe:animate-[scan-add-pop_340ms_cubic-bezier(0.34,1.56,0.64,1)_both]";

/** Where the scan is: being read, its reveal landing, the list to pick from, or one card's price. */
export type ScanView = "reading" | "reveal" | "list" | "card";

/**
 * The scan's steps after the camera. Being read: the card turns. Read: it lands on its front and its
 * details type in, then (unless the collector taps through) "Pick your card" when the match is
 * unsure, or straight to the card's price when it's sure. The sheet holds this so its title follows.
 */
export function useScanSteps(state: ConfirmSheetState) {
  const matches = state.kind === "ready" ? state.matches : null;
  // The card picked, by who it is (not its parallel): a re-read for a version, or sales that name its
  // parallel, keep the price screen on the same card.
  const [picked, setPicked] = useState<string | null>(null);
  // "Not this one? Pick another" on a card shown without the list: the list, on request.
  const [listAsked, setListAsked] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // A new scan starts over: its reveal plays, nothing is picked.
  if (state.kind === "matching" && (revealed || picked || listAsked)) {
    setRevealed(false);
    setPicked(null);
    setListAsked(false);
  }
  const reveal = useCallback(() => setRevealed(true), []);
  const at = picked && matches ? matches.findIndex((match) => cardIdentity(match) === picked) : -1;
  const sure = matches ? matchIsSure(matches) : false;
  const index = at >= 0 ? at : sure && !listAsked ? 0 : null;
  const view: ScanView = !matches ? "reading" : !revealed ? "reveal" : index != null ? "card" : "list";
  return {
    view,
    index,
    /** Only a card shown from the list, or one of several, can go back to the list. */
    canPickAnother: Boolean(matches && matches.length > 1),
    reveal,
    /** The card view comes next (not the list): where the reveal's card lands. */
    toCard: sure && !listAsked,
    pick: (next: number) => {
      if (matches?.[next]) setPicked(cardIdentity(matches[next]));
    },
    /** The collector opened "Pick your card" from a card that had skipped the list. */
    askedList: listAsked,
    backToList: () => {
      setPicked(null);
      setListAsked(true);
    },
  };
}

/** Who a card is, apart from its parallel: the player, year, set and card #. */
function cardIdentity(match: ScanMatch): string {
  return [match.playerName, match.yearLabel, match.setBrand, match.cardNumber].join("~");
}

export function ScanSteps({
  state,
  steps,
  photo,
  backPhoto = null,
  lookup,
  onAdd,
  onScanAnother,
  onSearch,
  onSapphire,
  onVersion,
  onGrade,
  onNotThis,
}: {
  state: Extract<ConfirmSheetState, { kind: "matching" | "ready" }>;
  steps: ReturnType<typeof useScanSteps>;
  photo: string | null;
  backPhoto?: string | null;
  lookup: CompLookup;
  onAdd: Props["onAdd"];
  onScanAnother: () => void;
  onSearch: () => void;
  onSapphire?: () => void;
  onVersion?: (version: string, rows: ScanMatch[]) => void;
  onGrade?: (grade: string) => void;
  onNotThis?: () => void;
}) {
  const ready = state.kind === "ready" ? state : null;
  const key = ready ? matchesKey(ready.matches) : "";
  const top = ready?.matches[0] ?? null;
  const { view, index, reveal, toCard } = steps;
  const root = useRef<HTMLDivElement>(null);
  // When this scan's card came onto the stage. Null: the sheet opened on a card already read.
  const startedAt = useRef<number | null>(null);
  const [phase, setPhase] = useState<"reading" | "final" | "hit" | "landing">("reading");
  const [landing, setLanding] = useState<RevealLanding | null>(null);
  // The card just landed: the sheet under it comes up once.
  const [arrived, setArrived] = useState(false);
  // This scan is a big hit: the effect it gets, once that has started (or its sale came in late).
  const [played, setPlayed] = useState<{ hit: Hit; plan: HitPlan } | null>(null);
  // How the hit effect ended. "failed": no WebGL after all, or it threw: the normal reveal takes over.
  const [outcome, setOutcome] = useState<"done" | "failed" | null>(null);
  // The hit again, full screen, only when asked: tapped ("replay"), or to save its clip ("share").
  const [replay, setReplay] = useState<"replay" | "share" | null>(null);
  // The sale that made this card a hit came in after the sheet was up: its row lights once, in place.
  const [lateGlow, setLateGlow] = useState(false);
  // A new scan starts over.
  if (!ready && (phase !== "reading" || arrived || played || outcome || replay || lateGlow)) {
    setLateGlow(false);
    setPhase("reading");
    setArrived(false);
    setPlayed(null);
    setOutcome(null);
    setReplay(null);
  }
  // The version answers and pick made on the scanned card so far (see CardPrice's kept).
  const [kept, setKept] = useState<{ card: string; said: KeptPick } | null>(null);
  if (!ready && kept) setKept(null);
  const reading = !ready;
  // Decided once per scan, when its match comes in: the hit effect, or the normal reveal.
  const decided = useRef<{ plan: { hit: Hit; plan: HitPlan } | null; draws: boolean } | null>(null);
  useEffect(() => {
    if (!reading) return;
    startedAt.current = performance.now();
    decided.current = null;
  }, [reading, photo]);

  // Only a card we are sure of, with its own photo, from what it and its sales really say.
  const hitNow = ready && toCard && photo ? hitFor(ready.matches[0], ready.solds) : null;
  const hitRef = useRef(hitNow);
  useEffect(() => {
    hitRef.current = hitNow;
  });

  // The match is in. A read that beat the first sweep lets it finish (the one sweep it gets); a
  // slower one gets a last brighter pass. Then the card turns and glides to its slot, locks in with
  // a firmer haptic, and the sheet comes up under it. Never a wait beyond that.
  const sure = ready ? matchIsSure(ready.matches) : false;
  useEffect(() => {
    if (view !== "reveal") return;
    const reduced = reducedMotion();
    if (!decided.current) {
      const hit = hitRevealsOn() ? hitRef.current : null;
      // Reduce Motion: no effect and no shake, but the hit still counts and still buzzes.
      const draws = hit != null && !reduced && webglAvailable();
      const plan = hit && (draws || reduced) ? { hit, plan: hitPlan(hit, { first: firstHitPending() }) } : null;
      recordScan(hit != null);
      decided.current = { plan, draws };
    }
    const { plan: hitPlay, draws } = decided.current;
    const lock = () => {
      // Reduce Motion on a hit: no effect played, so its one buzz is here.
      // That buzz is all of the hit there is with Reduce Motion, so the first hit is used here.
      if (hitPlay && reduced) {
        haptic(hitPlay.plan.impactHaptic);
        if (hitPlay.plan.first) markFirstHit();
      } else haptic(sure ? "lockSure" : "lock");
      setArrived(true);
      reveal();
    };
    const clear = (timers: number[]) => () => timers.forEach((timer) => window.clearTimeout(timer));
    if (reduced) {
      return clear([window.setTimeout(() => hitPlay && setPlayed(hitPlay), 0), window.setTimeout(lock, REVEAL_REDUCED_MS)]);
    }
    const land = (delayMs: number) => [
      window.setTimeout(() => {
        setLanding(landingFor(root.current, toCard));
        setPhase("landing");
      }, delayMs),
      window.setTimeout(lock, delayMs + REVEAL_LAND_MS),
    ];
    // A hit: its effect starts now, in place of the sweep, and the card lands when it is done. A
    // fast scan never waits on it: the effect and the landing fit the normal reveal's time.
    if (hitPlay && draws && outcome !== "failed") {
      if (outcome === "done") return clear(land(0));
      return clear([
        window.setTimeout(() => {
          setPlayed(hitPlay);
          setPhase("hit");
        }, 0),
        // The effect never reported back: don't leave the card on the stage.
        window.setTimeout(() => setOutcome((now) => now ?? "failed"), hitPlay.plan.durationMs + 1200),
      ]);
    }
    if (outcome === "failed") {
      // The effect couldn't play: the normal reveal's last pass, then the landing.
      return clear([
        window.setTimeout(() => {
          setPlayed(null);
          setPhase("final");
        }, 0),
        ...land(REVEAL_FINAL_SWEEP_MS),
      ]);
    }
    const { finalSweep, delayMs } = landingDelayMs(startedAt.current == null ? 0 : performance.now() - startedAt.current);
    const timers = [
      window.setTimeout(() => {
        if (finalSweep) setPhase("final");
      }, 0),
      window.setTimeout(() => {
        setLanding(landingFor(root.current, toCard));
        setPhase("landing");
      }, delayMs),
      window.setTimeout(lock, delayMs + REVEAL_LAND_MS),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [view, reveal, sure, toCard, outcome]);

  // The scan landed as a normal card, then its sale came in at $100 or more: it is a hit after
  // all. The sheet is already up, so nothing takes the screen over: the hit's row comes in with a
  // small glow and one buzz, and the streak counts it. The effect itself plays on Replay. The
  // "first hit" stays unused until an effect really plays.
  const late = view === "card" && index === 0 && !played && hitNow != null;
  useEffect(() => {
    const hit = hitRef.current;
    if (!late || !hit || !decided.current || decided.current.plan || !hitRevealsOn()) return;
    const reduced = reducedMotion();
    const plan = { hit, plan: hitPlan(hit, { first: firstHitPending() }) };
    decided.current = { plan, draws: false };
    recordLateHit();
    if (!reduced && !webglAvailable()) return;
    window.setTimeout(() => {
      setPlayed(plan);
      setLateGlow(true);
      haptic(plan.plan.impactHaptic);
    }, 0);
  }, [late]);

  useEffect(() => {
    if (!arrived) return;
    const timer = window.setTimeout(() => setArrived(false), 800);
    return () => window.clearTimeout(timer);
  }, [arrived]);

  const replayed =
    replay && played && photo && ready && typeof document !== "undefined"
      ? createPortal(
          <HitReplay
            hit={played.hit}
            match={ready.matches[0]}
            photo={photo}
            first={played.plan.first}
            mode={replay}
            onPlayed={() => played.plan.first && markFirstHit()}
            onClose={() => setReplay(null)}
          />,
          document.body,
        )
      : null;

  if (ready && view === "card" && index != null && ready.matches[index]) {
    return (
      <>
      <CardPrice
        key={`${key}#${index}`}
        arrive={arrived}
        hit={played ? { hit: played.hit, onReplay: () => setReplay("replay"), onShare: () => setReplay("share"), glow: lateGlow } : null}
        photo={photo}
        matches={promoteMatch(ready.matches, index)}
        scanMatch={ready.matches[0]}
        solds={ready.solds}
        lookup={lookup}
        onAdd={onAdd}
        onScanAnother={onScanAnother}
        onSearch={onSearch}
        onSapphire={index === 0 ? onSapphire : undefined}
        onVersion={onVersion}
        kept={kept?.card === cardIdentity(ready.matches[index]) ? kept.said : null}
        onKeep={(said) => setKept({ card: cardIdentity(ready.matches[index]), said })}
        // The photo check looked at the scanned card: its pick is never another row's.
        photoVersion={index === 0 ? ready.photoVersion : undefined}
        // The grade is the scanned slab's own: a row picked from the list is read again as that slab too.
        onGrade={onGrade}
        onNotThis={onNotThis}
        onBack={steps.canPickAnother ? steps.backToList : undefined}
        how={ready.how ? { ...ready.how, pickListShown: ready.how.pickListShown || steps.askedList } : null}
      />
      {replayed}
      </>
    );
  }
  if (ready && view === "list") {
    return (
      <div className={`space-y-6 ${arrived ? `${SHEET_RISE_REST} ${SCENE_HEIGHT}` : ""}`}>
        <RevealSpinCard photo={photo} backPhoto={backPhoto} motion="rest" size="small" />
        <PickCard matches={ready.matches} onPick={steps.pick} photo={photo} quiet={ready.matches.map((match) => (match.otherBrand ? CONFIRM_COPY.otherBrand : null))} />
        <div className="flex justify-center">
          <QuietButton onClick={onSearch}>{CONFIRM_COPY.noneOfThese}</QuietButton>
        </div>
      </div>
    );
  }
  // What was read so far: the phone's own read while the card is matched, then the match itself.
  const lines = top ? revealFields(top) : revealFieldsFromRead(state.kind === "matching" ? state.read : null);
  return (
    <div ref={root} onClick={ready ? reveal : undefined} className={`flex flex-col ${SCENE_HEIGHT}`}>
      <RevealSpinCard
        key={photo ?? "none"}
        photo={photo}
        backPhoto={backPhoto}
        motion={ready ? phase : "reading"}
        landing={landing}
        overlay={
          ready && phase === "hit" && played && photo ? (
            <HitReveal
              hit={played.hit}
              plan={played.plan}
              photo={photo}
              onDone={() => {
                // The effect played to its end: only now is the one-time first hit used. A
                // fallback to the normal reveal leaves it for the next hit.
                if (played.plan.first) markFirstHit();
                setOutcome("done");
              }}
              onFail={() => setOutcome("failed")}
            />
          ) : null
        }
      />
      <div className="pt-4">
        <RevealFields lines={lines} leaving={phase === "landing"} />
      </div>
    </div>
  );
}

/**
 * The reveal fills the sheet to its full height (the scene sheet's 94dvh, less its grabber, title
 * row and padding), so the sheet is already as tall as the card's own sheet: the card lands in its
 * slot and nothing under it jumps.
 */
const SCENE_HEIGHT = "min-h-[calc(94dvh-5.625rem-env(safe-area-inset-bottom))]";

/** The sheet under the landed card: one fade and slide up, the whole piece together. Reduced motion: a fade. */
const SHEET_RISE = "motion-safe:animate-[reveal-sheet-rise_320ms_cubic-bezier(0.16,1,0.3,1)_both] motion-reduce:animate-[add-fade_200ms_ease-out_both]";
/** The same, for everything on the sheet but the card's own row (its photo is where the card landed). */
const SHEET_RISE_REST =
  "motion-safe:[&>*:not(:first-child)]:animate-[reveal-sheet-rise_320ms_cubic-bezier(0.16,1,0.3,1)_both] motion-reduce:[&>*:not(:first-child)]:animate-[add-fade_200ms_ease-out_both]";

/**
 * Where the reveal's card lands, centered either way: the hero on the card's sheet (45% of the sheet
 * wide, 208 at most), or the small card above "Pick your card" (96 wide). Null when the page has no
 * layout (tests).
 */
function landingFor(root: HTMLElement | null, toCard: boolean): RevealLanding | null {
  const card = root?.querySelector<HTMLElement>('[data-reveal="scan-card"] > div');
  if (!root || !card) return null;
  const box = root.getBoundingClientRect();
  const from = card.getBoundingClientRect();
  if (!from.width) return null;
  const width = toCard ? Math.min(box.width * 0.45, HERO_MAX_PX) : 96;
  const left = box.left + (box.width - width) / 2;
  const top = toCard ? box.top + HERO_TOP_PX : box.top + 4;
  return { x: left - from.left, y: top - from.top, scale: width / from.width };
}

const TREND_TEXT = { up: "Trending up", down: "Trending down", flat: "Steady" } as const;

function saleDay(iso: string | null): string {
  if (!iso) return "Recent";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Recent";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function dollars(cents: number): string {
  return money(cents / 100);
}

/** The value card: a soft panel, roomy, the same for every state so nothing jumps as it fills in. */
const VALUE_BOX = "rounded-3xl bg-zinc-50 p-6 ring-1 ring-zinc-900/5 ring-inset dark:bg-white/[0.035] dark:ring-white/10";

function ValueCard({ state, children, ...props }: { state: string; children: ReactNode; role?: string; "aria-busy"?: boolean; "data-slot"?: string }) {
  return (
    <div data-slot="value-card" data-state={state} className={VALUE_BOX} {...props}>
      {children}
    </div>
  );
}

/** No value yet, said calmly: a quiet mark and the plain line, never a warning. */
function CalmNote({ title, body }: { title: string; body?: string | null }) {
  return (
    <div className="flex items-start gap-4">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-violet-600/10 text-violet-600 dark:text-[#A78BFA]">
        <Hourglass className="size-[1.125rem]" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 pt-2">
        <p className="text-15 leading-5 font-medium text-pretty">{title}</p>
        {body ? <p className="mt-1 text-sm leading-5 text-zinc-600 text-pretty dark:text-zinc-400">{body}</p> : null}
      </div>
    </div>
  );
}

function ValuePanel({
  result,
  looking,
  onRetry,
  assumedBase,
  serialRun = null,
  onPick,
  estimate = null,
  insertName,
}: {
  result: ScanCompResult | undefined;
  /** The card is this insert (Rookie Code): its plain version reads as the insert, never "Base". */
  insertName?: string;
  /** Last year's similar cards, only under "No sales yet". */
  estimate?: ScanEstimate | null;
  /** Tap another parallel the sales name, to price the card as it. */
  onPick?: (label: string) => void;
  /** The card's print run, shown with the parallel the sales are for. */
  serialRun?: number | null;
  /** The live eBay search is running: say so, it takes a few seconds. */
  looking: boolean;
  onRetry: () => void;
  assumedBase: boolean;
}) {
  if (!result) {
    return (
      <ValueCard state="loading" aria-busy>
        {looking ? (
          <p className="mb-2 text-13 font-medium text-zinc-500 dark:text-zinc-400" role="status">
            {COMP_COPY.looking}
          </p>
        ) : (
          <p className="sr-only" role="status">
            {COMP_COPY.checking}
          </p>
        )}
        <PriceWaiting />
        <PriceWaiting slot="low" />
        <PriceWaiting slot="high" />
        <div className={`h-4 w-12 ${skeletonBar}`} />
        <div className={`mt-2 h-10 w-36 ${skeletonBar}`} />
        <div className={`mt-2 h-4 w-56 ${skeletonBar}`} />
        <div className={`mt-6 h-4 w-full ${skeletonBar}`} />
        <div className={`mt-4 h-4 w-full ${skeletonBar}`} />
      </ValueCard>
    );
  }

  if (result.status === "unavailable") {
    return (
      <ValueCard state="unavailable" role="alert">
        <p className="text-sm font-medium">{COMP_COPY.unavailable}</p>
        <p className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{COMP_COPY.unavailableBody}</p>
        <QuietButton onClick={onRetry} className="-ml-3 mt-2">
          {COMP_COPY.retry}
        </QuietButton>
      </ValueCard>
    );
  }

  if (result.status === "split") {
    return (
      <ValueCard state="split">
        <SplitGroups groups={result.groups} missing={result.missing} onPick={onPick} insertName={insertName} />
      </ValueCard>
    );
  }

  if (result.status === "limited") {
    return (
      <ValueCard state="limited" role="status">
        <p className="text-sm font-medium">{quickCompLimitMessage(result.reason)}</p>
      </ValueCard>
    );
  }

  if (result.status === "grade") {
    return (
      <ValueCard state="grade" role="status" data-slot="pick-grade">
        <p className="text-sm font-medium">{COMP_COPY.pickGrader}</p>
      </ValueCard>
    );
  }

  if (result.status === "version") {
    return (
      <ValueCard state="version" role="status" data-slot="pick-version">
        <p className="text-sm font-medium">{COMP_COPY.pickVersion}</p>
      </ValueCard>
    );
  }

  if (result.status === "none") {
    return (
      <ValueCard state="none">
        <CalmNote title={result.searched ? COMP_COPY.noneSearched : COMP_COPY.none} body={result.searched ? COMP_COPY.noneSearchedBody : null} />
        {result.searched && estimate ? <SimilarEstimate estimate={estimate} /> : null}
      </ValueCard>
    );
  }

  const tone = result.trend;
  const named = (withRun: boolean) =>
    result.parallel ? (
      // Named by the sales it's priced from, so a Fuchsia /299 is never called Base.
      <span>
        {" · "}
        {versionLabel(result.parallel, insertName)}
        {serialRun && withRun && !isUnnamedRunLabel(result.parallel) ? <span className="font-mono tabular-nums"> /{serialRun}</span> : null}
      </span>
    ) : null;
  return (
    <ValueCard state={result.medianCents != null ? "value" : "few"}>
      {result.medianCents != null ? (
        <>
          <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">
            {COMP_COPY.value}
            {result.parallel ? named(result.parallel !== "Base") : assumedBase ? <span> · Base</span> : null}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <RollingPrice data-slot="value-price" className="font-mono text-[2.5rem] leading-none font-semibold tracking-tight tabular-nums">
              {dollars(result.medianCents)}
            </RollingPrice>
            {tone ? (
              <span className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium ${MOVE_PILL[tone]}`}>
                <MoveArrow tone={tone} />
                {TREND_TEXT[tone]}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm leading-5 text-zinc-600 tabular-nums dark:text-zinc-400">
            {result.lowCents != null && result.highCents != null && result.lowCents !== result.highCents ? (
              <>
                {COMP_COPY.range}{" "}
                <RollingPrice as="span" slot="low">
                  {dollars(result.lowCents)}
                </RollingPrice>{" "}
                and{" "}
                <RollingPrice as="span" slot="high">
                  {dollars(result.highCents)}
                </RollingPrice>
                {" · "}
              </>
            ) : null}
            {COMP_COPY.basedOn} {scanSaleSpanLabel(result)}
          </p>
        </>
      ) : (
        <CalmNote title={COMP_COPY.fewSales} />
      )}

      <SalesDots sales={result.sales} medianCents={result.medianCents} lowCents={result.lowCents} highCents={result.highCents} />

      <p className="mt-6 text-13 font-medium text-zinc-500 dark:text-zinc-400">
        {COMP_COPY.sales}
        {named(true)}
      </p>
      <ul className="mt-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
        {result.sales.slice(0, 5).map((sale, index) => (
          <li data-slot="sale-row" key={`${sale.soldAt ?? "sale"}-${index}`} className="flex min-h-11 items-center justify-between gap-4 text-sm">
            <span className="text-zinc-600 tabular-nums dark:text-zinc-400">{soldBeside(saleDay(sale.soldAt), sale.marketplace)}</span>
            <span className="font-mono font-medium tabular-nums">{dollars(sale.priceCents)}</span>
          </li>
        ))}
      </ul>
      {onPick && result.parallel === "Base" && result.groups ? (
        <OtherGroups groups={result.groups.filter((group) => group.label !== "Base")} onPick={onPick} />
      ) : null}
      <p data-slot="credit" className="mt-4 text-xs leading-4 text-zinc-500 dark:text-zinc-400">
        {COMP_COPY.credit}
        {updatedCredit(result.asOf)}
      </p>
    </ValueCard>
  );
}
