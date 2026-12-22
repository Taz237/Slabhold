"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Camera, Users } from "lucide-react";
import {
  NameSearch,
  nameAlreadyPicked,
  toggleName,
  toggleSport,
  useCollectSports,
  withoutName,
} from "@/components/collect-editor";
import { useCollection } from "@/components/collection-provider";
import { InviteWelcome } from "@/components/invite/invite-welcome";
import { OnboardingIntroPart } from "@/components/onboarding/intro-loader";
import { InstallGuide, useInstallPlatform, type GuidePlatform } from "@/components/onboarding/install-step";
import { FirstScanDemo } from "@/components/onboarding/first-scan-demo";
import { SlabLabel } from "@/components/onboarding/slab-label";
import { SportTiles } from "@/components/onboarding/sport-tiles";
import { SuggestionRow, type SetupPerson } from "@/components/onboarding/suggestion-row";
import { useNativeApp } from "@/components/onboarding/use-install-platform";
import { useSocial } from "@/components/social-provider";
import {
  SETUP_STEPS,
  setupProgress,
  setupStepAfter,
  setupSuggestions,
  setupVisible,
  type SetupState,
  type SetupStep,
} from "@/lib/onboarding/first-run";
import {
  completeSetup,
  readInstallChoice,
  readSetupState,
  setSetupActive,
  writeInstallChoice,
  writeSetupState,
} from "@/lib/onboarding/store";
import { introSeen, introShows } from "@/lib/onboarding/intro";
import { loadSuggestionCards, withCardsFirst, type SuggestionCard } from "@/lib/onboarding/suggestion-cards";
import { effectiveFollowCount } from "@/lib/social/first-run";
import { followedAccountIds } from "@/lib/social/timeline";
import { interestLoadFromError, readInterestsWithRetry } from "@/lib/onboarding/interests-load";
import { installStepShows, type InstallChoice } from "@/lib/pwa/install-step";
import {
  canAddPick,
  interestWriteRows,
  interestsAnswered,
  persistInterestRows,
  PICK_LIMIT,
  PICK_LIMIT_MESSAGE,
  schemaMissing,
  trapTabTarget,
  type InterestHit,
  type InterestLoad,
  type InterestRow,
} from "@/lib/social/collect-interests";
import type { CollectInterest } from "@/lib/social/follow-rank";
import { isRecentAccount } from "@/lib/social/get-started";
import { loadServerSuggestions, SETUP_SUGGESTION_LIMIT } from "@/lib/social/load-suggestions";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import { getSupabaseConfig } from "@/lib/supabase/client";


const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const STEP_IN = "motion-safe:animate-[add-step-in_220ms_cubic-bezier(0.2,0.7,0.2,1)_both]";
const STEP_BACK = "motion-safe:animate-[add-step-back_220ms_cubic-bezier(0.2,0.7,0.2,1)_both]";

const primaryButton =
  "flex h-14 w-full items-center justify-center gap-2 rounded-full bg-violet-600 text-17 font-semibold text-white active:scale-[0.98] disabled:opacity-50 motion-reduce:transform-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none";
const secondaryButton =
  "flex h-14 w-full items-center justify-center rounded-full border border-zinc-300 text-17 font-semibold text-zinc-900 hover:bg-zinc-100 active:scale-[0.98] motion-reduce:transform-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none dark:border-white/20 dark:text-zinc-50 dark:hover:bg-white/10";

/** The last setup step, for an account with no cards. */
export const FIRST_SCAN_COPY = {
  title: "Scan your first card",
  body: "See what it sold for.",
  scan: "Scan a card",
  notNow: "Not now",
} as const;
export const FIRST_SCAN_HREF = "/scan";

/** Enough people that Home opens on a feed. Never required. */
const FOLLOW_AIM = 3;
/** The longest the people step waits for their cards before it shows without them. */
const CARDS_WAIT_MS = 1500;

function focusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

async function readInterests(userId: string): Promise<InterestLoad> {
  const supabase = await loadSupabaseBrowser();
  // Local mode has no client and no interests table. Hosted mode always has one: none means it failed.
  if (!supabase) return getSupabaseConfig().configured ? { status: "error" } : { status: "missing" };
  const { data, error } = await supabase
    .from("profile_interests")
    .select("kind, value")
    .eq("user_id", userId);
  if (error) {
    if (!schemaMissing(error)) console.warn("profile_interests", error.message);
    return interestLoadFromError(error);
  }
  return {
    status: "ready",
    rows: ((data ?? []) as { kind?: string; value?: string }[])
      .filter((row) => row.kind && row.value)
      .map((row) => ({ kind: row.kind, value: row.value }) as InterestRow),
  };
}

async function writeInterests(
  userId: string,
  rows: InterestRow[],
): Promise<"saved" | "missing" | "limit" | "error"> {
  const supabase = await loadSupabaseBrowser();
  if (!supabase) return "missing";
  return persistInterestRows(supabase, userId, rows);
}

/**
 * First-run setup: what you collect, a few collectors to follow, then your first card. The one ask
 * for the phone (alerts in the iPhone app, Add to Home Screen on the web) waits until after the
 * people step, when there is someone to hear from. Every step can be skipped.
 * Replaces the old collecting prompt, and Home's older prompts wait while it
 * is open.
 */
export function FirstRunSetup() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { user, mode, suggestions, refreshSuggestions, followMany, isFollowing, followingCount, follows } = useSocial();
  const { cards, ready: cardsReady } = useCollection();
  const userId = user?.id ?? null;
  const [load, setLoad] = useState<InterestLoad>({ status: "loading" });
  const [stored, setStored] = useState<{ userId: string | null; value: SetupState | null }>({
    userId: null,
    value: null,
  });
  const [installChoice, setInstallChoice] = useState<{ userId: string | null; value: InstallChoice | null }>({
    userId: null,
    value: null,
  });
  const [step, setStep] = useState<SetupStep>("collect");
  const [intro, setIntro] = useState<{ userId: string | null; seen: boolean }>({ userId: null, seen: true });
  const [direction, setDirection] = useState<1 | -1>(1);
  const [sports, setSports] = useState<string[]>([]);
  const [names, setNames] = useState<CollectInterest[]>([]);
  const [catalogSports, setCatalogSports] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState<SetupPerson[] | null>(null);
  // The cards under one list of people. A new list waits for its own (or for the time limit), so nothing
  // moves under a thumb, and coming back to the same list keeps what it had.
  const [peopleCards, setPeopleCards] = useState<{ ids: string; cards: ReadonlyMap<string, SuggestionCard[]> } | null>(null);
  const [limitNote, setLimitNote] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<() => void>(() => {});
  const titleId = useId();
  const sportOptions = useCollectSports(catalogSports);
  const platform = useInstallPlatform();
  const nativeApp = useNativeApp();

  if (stored.userId !== userId) {
    const value = userId && typeof window !== "undefined" ? readSetupState(userId) : null;
    setStored({ userId, value });
    if (value && value !== "done") setStep(value);
  }
  if (intro.userId !== userId) {
    setIntro({ userId, seen: userId && typeof window !== "undefined" ? introSeen(userId) : true });
  }
  if (installChoice.userId !== userId) {
    const value = userId && typeof window !== "undefined" ? readInstallChoice(userId) : null;
    setInstallChoice({ userId, value });
  }

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void readInterestsWithRetry(() => readInterests(userId)).then((next) => {
      if (!cancelled) setLoad(next);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Local mode seeds the same demo cards for every account, so only
  // follows and account age say "new" there.
  const localNewUser =
    mode === "local" &&
    Boolean(user) &&
    followingCount(userId ?? "") === 0 &&
    isRecentAccount(user?.createdAt ?? "");
  const hasOwnCards = mode === "supabase" && cardsReady && cards.length > 0;

  const visible =
    stored.userId === userId &&
    setupVisible({
      signedIn: Boolean(user),
      stored: stored.value,
      table: load.status,
      answered: load.status === "ready" ? interestsAnswered(load.rows) : false,
      pathname,
      localNewUser,
      recentAccount: mode === "supabase" && isRecentAccount(user?.createdAt ?? ""),
    });

  // Add to Home Screen comes once, between the people and the first card.
  const installFirst =
    visible &&
    installChoice.userId === userId &&
    installStepShows({ platform, choice: installChoice.value, setupStored: stored.value });
  // In the iPhone app that spot is the alerts ask. The updates account everyone follows doesn't count.
  const chosenFollows = userId ? effectiveFollowCount(followedAccountIds(follows, userId)) : 0;
  const introUp =
    intro.userId === userId &&
    introShows({ setupShown: visible && !installFirst, step, seen: intro.seen, nativeApp, following: chosenFollows });
  const setupShown = visible && !installFirst && !introUp;

  useEffect(() => {
    setSetupActive(visible);
  }, [visible]);

  useEffect(() => () => setSetupActive(false), []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void supabase
        .from("card_catalog")
        .select("sport")
        .limit(400)
        .then(({ data }) => {
          if (cancelled || !data) return;
          setCatalogSports(
            (data as { sport?: string | null }[])
              .map((row) => row.sport ?? "")
              .filter(Boolean),
          );
        });
    }).catch(() => {
      // supabase-js failed to load: the built-in sports list stays.
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  // Home's suggestions drop anyone you follow. Here the list holds still, so a follow says "Following" in place.
  if (step === "people" && people === null && suggestions.length > 0) {
    setPeople(
      suggestions.map((profile) => ({
        userId: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        avatarUrl: profile.avatarDataUrl,
        accent: profile.accent,
        reason: profile.suggestionReason ?? null,
        isTest: profile.isTest,
      })),
    );
  }

  // The cards under each suggested collector, in one read of what's already public.
  const ranked = setupSuggestions(people ?? [], userId).slice(0, SETUP_SUGGESTION_LIMIT);
  const peopleIds = ranked.map((person) => person.userId).join(",");
  const cardsReadyFor = peopleCards?.ids === peopleIds ? peopleCards.cards : null;
  const wantCards = setupShown && step === "people" && peopleIds !== "" && !cardsReadyFor;
  useEffect(() => {
    if (!wantCards) return;
    let settled = false;
    const settle = (found: ReadonlyMap<string, SuggestionCard[]>) => {
      if (settled) return;
      settled = true;
      setPeopleCards({ ids: peopleIds, cards: found });
    };
    let soFar: ReadonlyMap<string, SuggestionCard[]> = new Map();
    const timer = window.setTimeout(() => settle(soFar), CARDS_WAIT_MS);
    void loadSupabaseBrowser()
      .then((supabase) => (supabase ? loadSuggestionCards(supabase, peopleIds.split(","), (found) => (soFar = found)) : new Map<string, SuggestionCard[]>()))
      .then(settle)
      // The list reads fine without them.
      .catch(() => settle(soFar));
    return () => {
      settled = true;
      window.clearTimeout(timer);
    };
  }, [wantCards, peopleIds]);

  // Each step opens at its top, however far down the last one was.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [step]);

  useEffect(() => {
    closeRef.current = () => {
      if (!busy) void go("skip");
    };
  });

  useEffect(() => {
    if (!setupShown) return;
    const root = dialogRef.current;
    if (!root) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const docEl = document.documentElement;
    const overflow = docEl.style.overflow;
    docEl.style.overflow = "hidden";
    const items = () => focusable(root);
    root.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = items();
      const active = list.indexOf(document.activeElement as HTMLElement);
      const next = trapTabTarget(list.length, active, event.shiftKey);
      if (next == null) return;
      event.preventDefault();
      list[next]?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      docEl.style.overflow = overflow;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [setupShown]);

  if (!visible || !user) return null;
  const me = user;

  if (installFirst) {
    return (
      <InstallGuide
        platform={platform as GuidePlatform}
        variant="onboarding"
        email={me.email}
        onDone={(choice) => {
          writeInstallChoice(me.id, choice);
          setInstallChoice({ userId: me.id, value: choice });
        }}
      />
    );
  }

  function endIntro() {
    setIntro({ userId: me.id, seen: true });
  }

  if (introUp) {
    return (
      <OnboardingIntroPart userId={me.id} onEnd={endIntro} />
    );
  }

  const pickCount = sports.length + names.length;
  const limitMessage = limitNote ?? (pickCount >= PICK_LIMIT ? PICK_LIMIT_MESSAGE : null);

  function remember(value: SetupState) {
    writeSetupState(me.id, value);
    setStored({ userId: me.id, value });
  }

  function addSport(sport: string) {
    const removing = sports.some((item) => item.toLowerCase() === sport.toLowerCase());
    if (!removing && !canAddPick(pickCount)) {
      setLimitNote(PICK_LIMIT_MESSAGE);
      return;
    }
    setLimitNote(null);
    setSports((current) => toggleSport(current, sport));
  }

  function addName(hit: InterestHit) {
    const exists = nameAlreadyPicked(names, hit);
    if (!exists && !canAddPick(pickCount)) {
      setLimitNote(PICK_LIMIT_MESSAGE);
      return;
    }
    setLimitNote(null);
    setNames((current) => toggleName(current, hit));
  }

  /** Saves the collect step. Skip records "skipped" so we don't ask again. */
  async function saveInterests(action: "skip" | "complete"): Promise<boolean> {
    if (load.status !== "ready") return true;
    setBusy(true);
    const picks = [...sports.map((value) => ({ kind: "sport" as const, value })), ...names];
    const rows = action === "skip" ? interestWriteRows("skip", picks) : interestWriteRows("complete", picks);
    try {
      const result = await writeInterests(me.id, rows);
      if (result === "limit") {
        setLimitNote(PICK_LIMIT_MESSAGE);
        return false;
      }
      if (result === "saved") {
        refreshSuggestions();
        if (action === "complete") {
          const supabase = await loadSupabaseBrowser();
          const ranked = supabase ? await loadServerSuggestions(supabase) : null;
          if (ranked) setPeople(ranked);
        }
      }
      return true;
    } catch {
      // A failed load moves on, the same as a failed save. Setup is never a trap.
      return true;
    } finally {
      setBusy(false);
    }
  }

  function finish(addCard: boolean) {
    remember("done");
    setSetupActive(false);
    completeSetup();
    // Scan opens the scanner. Not now lands on Home, with cards to browse and no prompt.
    router.push(addCard ? FIRST_SCAN_HREF : "/");
  }

  async function go(action: "next" | "skip" | "back") {
    if (step === "collect" && action !== "back") {
      const ok = await saveInterests(action === "skip" ? "skip" : "complete");
      if (!ok) return;
    }
    let target = setupStepAfter(step, action);
    // Collectors who already have cards don't need the first-card step.
    if (target === "card" && hasOwnCards) target = "done";
    if (target === "done") {
      finish(false);
      return;
    }
    remember(target);
    setDirection(action === "back" ? -1 : 1);
    setStep(target);
  }

  const shownPeople = withCardsFirst(ranked, cardsReadyFor ?? new Map());
  const followedHere = Math.min(FOLLOW_AIM, Math.max(chosenFollows, shownPeople.filter((profile) => isFollowing(profile.userId)).length));
  const collects = sports.join(" · ");
  const unfollowed = shownPeople.filter((profile) => !isFollowing(profile.userId));
  const stepNumber = SETUP_STEPS.indexOf(step) + 1;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-first-run
      className="fixed inset-0 z-50 flex flex-col bg-[var(--background)] text-[var(--foreground)] outline-none"
    >
      <header className="relative mx-auto w-full max-w-lg px-4 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div className="justify-self-start">
            {step !== "collect" ? (
              <button
                type="button"
                onClick={() => void go("back")}
                aria-label="Back"
                disabled={busy}
                className="-ml-1 grid h-11 w-11 place-items-center rounded-full hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:outline-none dark:hover:bg-white/10"
              >
                <ArrowLeft aria-hidden className="h-6 w-6" />
              </button>
            ) : (
              <span aria-hidden className="block h-11 w-11" />
            )}
          </div>
          <span className="font-mono text-11 font-medium text-zinc-500">
            {stepNumber} of {SETUP_STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => void go("skip")}
            disabled={busy}
            className="min-h-11 justify-self-end rounded-full px-3 text-15 font-semibold text-zinc-500 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:outline-none dark:hover:text-white"
          >
            Skip
          </button>
        </div>
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={1}
          aria-valuemax={SETUP_STEPS.length}
          aria-valuenow={stepNumber}
          aria-valuetext={`Step ${stepNumber} of ${SETUP_STEPS.length}`}
          className="mt-1 h-1 w-full rounded-full bg-zinc-200 dark:bg-white/10"
        >
          <div
            className="h-full rounded-full bg-[#7C3AED] transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${setupProgress(step) * 100}%` }}
          />
        </div>
      </header>

      <div ref={scrollRef} data-setup-scroll="" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-lg px-5 pt-5 empty:hidden">
          <InviteWelcome />
        </div>
        <div key={step} className={`mx-auto w-full max-w-lg px-5 pt-7 pb-6 ${direction === 1 ? STEP_IN : STEP_BACK}`}>
          {step === "collect" ? (
            <>
              <SlabLabel handle={me.username} joined={me.createdAt} line={collects} className="mb-6" />
              <h2 id={titleId} className="text-[1.75rem] leading-tight font-semibold tracking-tight">
                What do you collect?
              </h2>
              <p className="mt-2 text-15 leading-6 text-zinc-600 dark:text-zinc-400">
                Pick a sport or two. We&apos;ll use it to find your people.
              </p>
              <div className="mt-6">
                <SportTiles sports={sportOptions} selected={sports} onToggle={addSport} />
              </div>
              {load.status === "ready" ? (
                <div className="mt-8">
                  <h3 className="text-15 font-semibold">Favorite players or teams</h3>
                  <p className="mt-0.5 text-sm text-zinc-500">Optional. One is plenty.</p>
                  <div className="mt-3">
                    <NameSearch
                      sports={sports}
                      selected={names}
                      onAdd={addName}
                      onRemove={(hit) => {
                        setLimitNote(null);
                        setNames((current) => withoutName(current, hit));
                      }}
                    />
                  </div>
                </div>
              ) : null}
              {limitMessage ? <p className="mt-3 text-sm text-zinc-500">{limitMessage}</p> : null}
            </>
          ) : null}

          {step === "people" ? (
            <>
              <h2 id={titleId} className="text-[1.75rem] leading-tight font-semibold tracking-tight">
                Follow a few collectors
              </h2>
              <p className="mt-2 text-15 leading-6 text-zinc-600 dark:text-zinc-400">
                Their pickups, posts and cards fill your Home feed.
              </p>
              {shownPeople.length > 0 && !cardsReadyFor ? (
                <PeopleSkeleton />
              ) : shownPeople.length > 0 ? (
                <>
                  <div className="mt-4 flex items-center justify-between">
                    <FollowMeter count={followedHere} />
                    <button
                      type="button"
                      disabled={unfollowed.length === 0}
                      onClick={() => void followMany(unfollowed.map((profile) => profile.userId))}
                      className="inline-flex min-h-11 items-center rounded-full px-3 text-15 font-semibold text-violet-700 hover:bg-violet-600/10 disabled:text-zinc-400 dark:text-[#A78BFA]"
                    >
                      {unfollowed.length === 0 ? "Following all" : "Follow all"}
                    </button>
                  </div>
                  <ul className="divide-y divide-zinc-200 dark:divide-white/10">
                    {shownPeople.map((profile) => (
                      <SuggestionRow key={profile.userId} person={profile} cards={cardsReadyFor?.get(profile.userId) ?? []} />
                    ))}
                  </ul>
                </>
              ) : (
                <div className="mt-8 rounded-3xl border border-dashed border-zinc-300 px-6 py-10 text-center dark:border-white/15">
                  <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-violet-600/10 text-violet-600 dark:text-[#A78BFA]">
                    <Users aria-hidden className="h-6 w-6" />
                  </span>
                  <p className="mt-3 text-17 font-semibold tracking-tight">No suggestions yet</p>
                  <p className="mx-auto mt-1 max-w-xs text-sm leading-5 text-zinc-500">
                    We&apos;ll suggest collectors as they post. You can search for people any time.
                  </p>
                </div>
              )}
            </>
          ) : null}

          {step === "card" ? (
            <>
              <h2 id={titleId} className="text-[1.75rem] leading-tight font-semibold tracking-tight">
                {FIRST_SCAN_COPY.title}
              </h2>
              <p className="mt-2 text-15 leading-6 text-zinc-600 dark:text-zinc-400">
                {FIRST_SCAN_COPY.body}
              </p>
              <FirstScanDemo handle={me.username} joined={me.createdAt} sport={sports[0] ?? null} line={collects} />
            </>
          ) : null}
        </div>
      </div>

      <footer className="relative mx-auto w-full max-w-lg space-y-1 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {step === "card" ? (
          <>
            {/* Two real buttons, the same size: no cards on hand is a fine answer. */}
            <div data-slot="first-scan-actions" className="space-y-3">
              <button type="button" onClick={() => finish(true)} className={primaryButton}>
                <Camera aria-hidden className="h-5 w-5" />
                {FIRST_SCAN_COPY.scan}
              </button>
              <button type="button" onClick={() => finish(false)} className={secondaryButton}>
                {FIRST_SCAN_COPY.notNow}
              </button>
            </div>
          </>
        ) : (
          <button type="button" disabled={busy} onClick={() => void go("next")} className={primaryButton}>
            {busy ? "Saving…" : "Continue"}
          </button>
        )}
      </footer>
    </div>
  );
}

/** Three small card shapes that fill as they follow. A nudge, never a gate: Continue always works. */
function FollowMeter({ count }: { count: number }) {
  return (
    <p className="flex items-center gap-2 text-sm text-zinc-500">
      <span aria-hidden className="flex gap-1">
        {Array.from({ length: FOLLOW_AIM }, (_, index) => (
          <span
            key={index}
            className={`h-5 w-3.5 rounded-[3px] border transition-colors duration-200 motion-reduce:transition-none ${
              index < count ? "border-violet-600 bg-violet-600" : "border-zinc-300 dark:border-white/25"
            }`}
          />
        ))}
      </span>
      <span className="tabular-nums" aria-live="polite">
        {count === 0 ? `Try ${FOLLOW_AIM} to start` : count < FOLLOW_AIM ? `${count} of ${FOLLOW_AIM}` : "Your feed is set"}
      </span>
    </p>
  );
}

/** The same boxes as the list: a 44px header, then a person over four cards. */
function PeopleSkeleton() {
  const bone = "bg-zinc-200 dark:bg-white/10";
  return (
    <div data-people-loading="">
      <p role="status" className="sr-only">
        Loading collectors
      </p>
      <div aria-hidden>
      <div className="mt-4 h-11" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="border-b border-zinc-200 py-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className={`h-12 w-12 rounded-full ${bone}`} />
            <span className={`h-3.5 w-32 rounded ${bone}`} />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 pl-15">
            {[0, 1, 2, 3].map((card) => (
              <span key={card} className={`aspect-[5/7] rounded-md ${bone}`} />
            ))}
          </div>
        </div>
      ))}
      </div>
    </div>
  );
}
