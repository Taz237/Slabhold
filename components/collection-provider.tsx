"use client";

import { friendlyError } from "@/lib/errors/friendly";
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSocial } from "@/components/social-provider";
import { trackEvent } from "@/lib/analytics";
import { sessionHinted } from "@/lib/auth/session-hint";
import { pingBadgeCheck } from "@/lib/badges/client";
import { mergeCategories } from "@/lib/card-category";
import { loadUserCards, removeUserCard, saveUserCard } from "@/lib/social/cards";
import { adoptStoredPhoto } from "@/lib/collection/stored-photo";
import { earlyCards } from "@/lib/collection/early-cards";
import { postOffers } from "@/lib/social/post-offer";
import { isSaveTimeout } from "@/lib/save/attempt";
import { localCollection } from "@/lib/local-collection";
import { newId, nextAccent, saveCollection } from "@/lib/storage";
import { loadSupabaseBrowser, loadedSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import type { CardInput, SportsCard } from "@/lib/types";
import { snapshotOwnedCollection } from "@/lib/leaderboard/snapshot-before";
import { cardChangeNeedsSnapshot } from "@/lib/leaderboard/snapshot-trigger";
import { shouldRefreshCardValueOnEdit } from "@/lib/value/price-refresh";
import { forgetLastCardValues, scheduleCardValueRefresh } from "@/lib/value/use-card-values";
import { isPublicForSaleListing } from "@/lib/wants/listing";
import { pingCardCache } from "@/lib/cards/card-cache-ping";
import { pingWantMatch } from "@/lib/wants/ping";

export type SavedCard = {
  card: SportsCard;
  /** Settles when the queued save finishes. Rejects if that save fails. */
  saved: Promise<void>;
  /** The card as stored. Once `saved` resolves, its photo is the uploaded URL, not the local copy. */
  stored?: () => SportsCard;
};

type CollectionContextValue = {
  ready: boolean;
  /** True only after a load that returned this account's cards. */
  loaded: boolean;
  /** True when the last load failed. Stays false while a load is in flight. */
  loadFailed: boolean;
  cards: SportsCard[];
  syncError: string | null;
  getCard: (id: string) => SportsCard | undefined;
  addCard: (input: CardInput & { id?: string }) => SavedCard;
  updateCard: (id: string, patch: Partial<SportsCard>) => SavedCard;
  removeCard: (id: string) => void;
  /** Reads the cards again. Resolves with them, or null when the read failed. */
  reload: () => Promise<SportsCard[] | null>;
};

/** Shown when the collection fails to load. The raw error goes to the console. */
export const COLLECTION_LOAD_ERROR = "Couldn't load your collection";

/** One per page load: the first cards read, begun while the feed loads. */
const early = earlyCards(loadSupabaseBrowser, loadUserCards);

export const CollectionContext = createContext<CollectionContextValue | null>(null);

export function CollectionProvider({ children }: { children: React.ReactNode }) {
  const { ready: socialReady, mode, user, resetPublicCards } = useSocial();
  const [cards, setCards] = useState<SportsCard[]>([]);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const writes = useRef(new Map<string, Promise<unknown>>());
  const pendingDeletes = useRef<{ id: string; wasPublic: boolean }[]>([]);
  const deleteQueued = useRef(false);
  const flushDeletesRef = useRef<() => void>(() => undefined);
  const remote = mode === "supabase" && Boolean(user);
  const userId = user?.id ?? null;

  const enqueue = useCallback((cardId: string, job: () => Promise<void>) => {
    const prev = writes.current.get(cardId) ?? Promise.resolve();
    const next = prev.then(job, job);
    // Keep the queue moving after a failure, but return the original promise
    // so the caller can await this save and surface its error.
    writes.current.set(
      cardId,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }, []);

  // The raw error goes to the console. A failed load shows `shown` instead.
  const report = useCallback((error: unknown, shown?: string) => {
    const raw = error instanceof Error ? error.message : String(error);
    console.warn("[collection] sync failed:", raw);
    setSyncError(shown ?? friendlyError(error, "Couldn't save that change. Try again."));
  }, []);

  useEffect(() => {
    if (sessionHinted()) early.start();
  }, []);

  useEffect(() => {
    if (!socialReady) return;
    let cancelled = false;

    if (!remote || !userId) {
      const show = (list: SportsCard[]) => {
        if (cancelled) return;
        setCards(list);
        setSyncError(null);
        setLoaded(true);
        setLoadFailed(false);
        setReady(true);
      };
      if (mode === "local") void localCollection().then(show, () => show([]));
      else show([]);
      return () => {
        cancelled = true;
      };
    }

    const client = loadedSupabaseBrowser();
    if (!client) {
      // Signed in with no connection to read their cards: say so and offer Retry, never someone else's cards.
      setCards([]);
      setLoaded(false);
      setLoadFailed(true);
      setReady(true);
      return;
    }

    setLoaded(false);
    setLoadFailed(false);
    startTransition(() => setReady(false));
    // Read ahead while the feed loaded, unless a card was saved since: then read it fresh.
    const read = async () => {
      const ahead = await early.take(userId);
      return ahead && writes.current.size === 0 ? ahead : loadUserCards(client, userId);
    };
    read()
      .then((rows) => {
        if (cancelled) return;
        const { cards: merged, dirty } = mergeCategories(rows);
        cardsRef.current = merged;
        // Every card screen redraws when the collection lands. As a
        // transition React yields between tiles instead of one long task.
        startTransition(() => {
          setCards(merged);
          setSyncError(null);
          setLoaded(true);
          setLoadFailed(false);
          setReady(true);
        });
        for (const card of dirty) {
          enqueue(card.id, async () => {
            try {
              await saveUserCard(client, userId, card);
              if (isPublicForSaleListing(card)) pingWantMatch("listing", card.id);
              setSyncError(null);
            } catch (error) {
              report(error);
            }
          });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        report(error, COLLECTION_LOAD_ERROR);
        setCards([]);
        cardsRef.current = [];
        setLoaded(false);
        setLoadFailed(true);
        setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [enqueue, mode, remote, report, socialReady, userId]);

  useEffect(() => {
    if (ready && mode === "local") saveCollection(cards);
  }, [cards, mode, ready]);

  const getCard = useCallback(
    (id: string) => cards.find((card) => card.id === id),
    [cards],
  );

  /** The saved card with its stored photo URL, swapped into the collection in place of the local copy. */
  const takeStoredPhoto = useCallback((card: SportsCard, photoUrl: string | null): SportsCard => {
    const next = adoptStoredPhoto(cardsRef.current, card.id, card.photoDataUrl, photoUrl);
    if (next !== cardsRef.current) {
      cardsRef.current = next;
      setCards(next);
    }
    return photoUrl && card.photoDataUrl?.startsWith("data:") ? { ...card, photoDataUrl: photoUrl } : card;
  }, []);

  const addCard = useCallback(
    (input: CardInput & { id?: string }) => {
      const now = new Date().toISOString();
      const { id: explicitId, ...fields } = input;
      const id = explicitId ?? (remote ? crypto.randomUUID() : newId());
      const previous = cardsRef.current.find((item) => item.id === id);
      const card: SportsCard = {
        ...fields,
        id,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      };
      const next = previous
        ? cardsRef.current.map((item) => (item.id === id ? card : item))
        : [card, ...cardsRef.current];
      cardsRef.current = next;
      setCards(next);
      if (mode === "local") trackEvent("card_added");
      const forgetCard = (cardId: string) => {
        const remaining = cardsRef.current.filter((item) => item.id !== cardId);
        cardsRef.current = remaining;
        setCards(remaining);
      };
      const revertUpsert = () => {
        if (!previous) return;
        const latest = cardsRef.current.find((item) => item.id === id);
        if (!latest || latest.updatedAt !== card.updatedAt) return;
        const restored = cardsRef.current.map((item) => (item.id === id ? previous : item));
        cardsRef.current = restored;
        setCards(restored);
      };
      let saved = Promise.resolve();
      let stored = card;
      if (remote && userId) {
        const client = loadedSupabaseBrowser();
        if (client) {
          saved = enqueue(card.id, async () => {
            try {
              const { photoUrl } = await saveUserCard(client, userId, card);
              stored = takeStoredPhoto(card, photoUrl);
              trackEvent("card_added");
              pingBadgeCheck();
              if (card.isPublic) pingWantMatch("card", card.id);
              if (isPublicForSaleListing(card)) pingWantMatch("listing", card.id);
              setSyncError(null);
              scheduleCardValueRefresh(card.id);
            } catch (error) {
              report(error);
              if (previous) {
                if (!isSaveTimeout(error)) revertUpsert();
              } else {
                if (!isSaveTimeout(error)) forgetCard(card.id);
              }
              throw error;
            }
          });
        }
      }
      void saved.catch(() => undefined);
      // A new card (not the first, which has its own "Nice pickup" prompt): leave a "Post it" offer.
      // Several adds in a row keep only the last one. An upsert of a card we already had leaves none.
      if (!previous) {
        if (next.length > 1) {
          // A failed add that dropped its card drops the offer too.
          postOffers.offer({ cardId: card.id, at: Date.now(), saved, stored: () => stored }, () => cardsRef.current.some((item) => item.id === card.id));
        }
        else postOffers.drop(card.id);
      }
      return { card, saved, stored: () => stored };
    },
    [enqueue, mode, remote, report, takeStoredPhoto, userId],
  );

  const updateCard = useCallback(
    (id: string, patch: Partial<SportsCard>) => {
      const previous = cardsRef.current.find((card) => card.id === id);
      const next = cardsRef.current.map((card) =>
        card.id === id ? { ...card, ...patch, updatedAt: new Date().toISOString() } : card,
      );
      const updated = next.find((card) => card.id === id);
      cardsRef.current = next;
      setCards(next);
      if (!updated) {
        const saved = Promise.reject(new Error("Card not found."));
        void saved.catch(() => undefined);
        const card = (previous ?? { id }) as SportsCard;
        return { card, saved, stored: () => card };
      }
      const revert = () => {
        if (!previous) return;
        const latest = cardsRef.current.find((item) => item.id === id);
        if (!latest || latest.updatedAt !== updated.updatedAt) return;
        const restored = cardsRef.current.map((item) => (item.id === id ? previous : item));
        cardsRef.current = restored;
        setCards(restored);
      };
      let saved = Promise.resolve();
      let stored = updated;
      if (remote && userId) {
        const client = loadedSupabaseBrowser();
        if (client) {
          const needsRefresh =
            !previous || shouldRefreshCardValueOnEdit(previous, updated);
          if (needsRefresh) forgetLastCardValues();
          const needsSnapshot =
            !previous || cardChangeNeedsSnapshot(previous, updated);
          saved = enqueue(id, async () => {
            try {
              if (needsSnapshot) await snapshotOwnedCollection();
              const { photoUrl } = await saveUserCard(client, userId, updated);
              stored = takeStoredPhoto(updated, photoUrl);
              if (previous && previous.isPublic !== updated.isPublic) {
                pingCardCache(id);
                // Public card reads are cached per screen: read them again with the new visibility.
                resetPublicCards();
              }
              if (isPublicForSaleListing(updated)) pingWantMatch("listing", updated.id);
              setSyncError(null);
              if (needsRefresh) scheduleCardValueRefresh(id);
            } catch (error) {
              report(error);
              if (!isSaveTimeout(error)) revert();
              throw error;
            }
          });
        }
      }
      void saved.catch(() => undefined);
      return { card: updated, saved, stored: () => stored };
    },
    [enqueue, remote, report, resetPublicCards, takeStoredPhoto, userId],
  );

  const removeCard = useCallback(
    (id: string) => {
      const wasPublic = Boolean(cardsRef.current.find((card) => card.id === id)?.isPublic);
      const next = cardsRef.current.filter((card) => card.id !== id);
      cardsRef.current = next;
      setCards(next);
      if (!(remote && userId)) return;
      pendingDeletes.current.push({ id, wasPublic });
      if (deleteQueued.current) return;
      deleteQueued.current = true;
      queueMicrotask(() => flushDeletesRef.current());
    },
    [remote, userId],
  );

  const flushDeletes = useCallback(() => {
    const pending = pendingDeletes.current.splice(0);
    deleteQueued.current = false;
    if (!remote || !userId || pending.length === 0) return;
    const client = loadedSupabaseBrowser();
    if (!client) return;
    void (async () => {
      try {
        await snapshotOwnedCollection();
        for (const { id, wasPublic } of pending) {
          await enqueue(id, async () => {
            await removeUserCard(client, userId, id);
            if (wasPublic) pingCardCache(id);
            setSyncError(null);
          });
        }
      } catch (error) {
        report(error);
      }
    })();
  }, [enqueue, remote, report, userId]);

  useEffect(() => {
    flushDeletesRef.current = flushDeletes;
  }, [flushDeletes]);

  const reload = useCallback(async (): Promise<SportsCard[] | null> => {
    if (remote && userId) {
      const client = loadedSupabaseBrowser();
      if (!client) return null;
      try {
        const rows = await loadUserCards(client, userId);
        const { cards: merged } = mergeCategories(rows);
        cardsRef.current = merged;
        setCards(merged);
        setSyncError(null);
        setLoaded(true);
        setLoadFailed(false);
        return merged;
      } catch (error) {
        report(error, COLLECTION_LOAD_ERROR);
        setLoaded(false);
        setLoadFailed(true);
        return null;
      }
    }
    if (mode !== "local") return null;
    const stored = await localCollection();
    cardsRef.current = stored;
    setCards(stored);
    setLoaded(true);
    setLoadFailed(false);
    return stored;
  }, [mode, remote, report, userId]);

  const value = useMemo(
    () => ({
      ready,
      loaded,
      loadFailed,
      cards,
      syncError,
      getCard,
      addCard,
      updateCard,
      removeCard,
      reload,
    }),
    [ready, loaded, loadFailed, cards, syncError, getCard, addCard, updateCard, removeCard, reload],
  );

  return (
    <CollectionContext.Provider value={value}>{children}</CollectionContext.Provider>
  );
}

export function useCollection() {
  const ctx = useContext(CollectionContext);
  if (!ctx) throw new Error("useCollection must be used inside CollectionProvider");
  return ctx;
}

export function useDefaultAccent() {
  const { cards } = useCollection();
  return nextAccent(cards.length);
}
