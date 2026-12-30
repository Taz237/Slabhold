"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { CardSlabArt } from "@/components/card-slab-art";
import { tileArtCard } from "@/components/card-tile";
import { useCollection } from "@/components/collection-provider";
import { useSocial } from "@/components/social-provider";
import { readBrowserVisibilityChoice, writeBrowserVisibilityChoice } from "@/lib/cards/visibility-choice";
import { gradeText, photoSource, photoStatusAfter, type PhotoStatus } from "@/lib/collection/grid";
import { haptic } from "@/lib/ios/haptics";
import { isSaveTimeout } from "@/lib/save/attempt";
import { isBrandAccount } from "@/lib/leaderboard/brand-accounts";
import { publicTogglePatch } from "@/lib/offers/open-to-offers";
import { queueCardPost, pendingCardPost } from "@/lib/social/card-post-queue";
import { toPublicAttachment } from "@/lib/social/card-posts";
import { isOfficialUpdatesAccount } from "@/lib/social/official-updates";
import { POST_IT_COPY, asksProfileChoice, postItCaption, showsPostIt } from "@/lib/social/post-it";
import type { PostOffer } from "@/lib/social/post-offer";
import {
  addCardMayPost,
  cardPostId,
  recordCardPost,
  sharePostFromCard,
  shareSessionStore,
} from "@/lib/social/share-to-feed";
import { POST_LIMIT } from "@/lib/social/types";
import { isTestAccount } from "@/lib/test-accounts";
import type { SportsCard } from "@/lib/types";
import { useFocusTrap } from "@/lib/ui/focus-trap";

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]";
const mainButton = `flex min-h-12 w-full items-center justify-center rounded-full bg-violet-600 px-5 text-15 font-semibold text-white transition-[transform,opacity,background-color] duration-150 hover:bg-violet-500 motion-safe:active:scale-[0.98] motion-reduce:transition-none ${focusRing}`;
const quietButton = `flex min-h-11 w-full items-center justify-center rounded-full px-5 text-15 font-medium text-zinc-500 transition-colors duration-150 hover:text-zinc-900 motion-reduce:transition-none dark:hover:text-zinc-100 ${focusRing}`;

/** "Posted to your feed" stays this long, then the sheet closes on its own. */
export const POSTED_CLOSE_MS = 1100;

/**
 * The offer a card add left behind, once a screen has taken it (PostItOffer).
 * Decides whether the sheet shows for it.
 */
export function PostItGate({ offer, onClose }: { offer: PostOffer<SportsCard>; onClose: () => void }) {
  const { user } = useSocial();
  const { cards } = useCollection();
  const card = cards.find((item) => item.id === offer.cardId) ?? null;
  const userId = user?.id ?? null;
  const username = user?.username ?? "";

  // Decided once, when the offer arrives: the sheet's own post must not close it.
  const [shows] = useState(() => {
    const store = shareSessionStore();
    return showsPostIt({
      hasCard: true,
      signedIn: Boolean(userId),
      mayPost: addCardMayPost({
        isBrand: isBrandAccount(userId ?? undefined),
        isOfficial: isOfficialUpdatesAccount(userId ?? undefined),
        isTest: isTestAccount(username),
      }),
      alreadyPosted: Boolean((store && cardPostId(store, offer.cardId)) || pendingCardPost(offer.cardId)),
    });
  });

  useEffect(() => {
    if (!shows) onClose();
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!shows || !card || !userId) return null;
  return <PostItSheet card={card} offer={offer} userId={userId} onClose={onClose} />;
}

/**
 * A small sheet right after a card is added: the card, a caption to edit, and
 * Post it or Not now. Post it makes the same card post Add card makes (no new
 * post type), once. The first time, for a private card, it asks whether new
 * cards should show on the profile, and remembers the answer on this device.
 * Not now, the backdrop and Escape all just close it.
 */
export function PostItSheet({
  card,
  offer,
  userId,
  onClose,
}: {
  card: SportsCard;
  offer: Pick<PostOffer<SportsCard>, "saved" | "stored">;
  userId: string;
  onClose: () => void;
}) {
  const { createPost } = useSocial();
  const grade = gradeText(card);
  const { updateCard } = useCollection();
  const titleId = useId();
  const captionId = useId();
  const noteId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(() =>
    asksProfileChoice({ cardIsPublic: Boolean(card.isPublic), choice: readBrowserVisibilityChoice(userId) }),
  );
  const [caption, setCaption] = useState(() => postItCaption(card));
  const [status, setStatus] = useState<"idle" | "posting" | "posted" | "failed">("idle");
  const sending = useRef(false);
  // The card as it is now, for a post that starts later than this render.
  const cardRef = useRef(card);
  // While a post is sending nothing closes the sheet, so a failure is always seen.
  const inFlight = useRef(false);
  // How to put a card this sheet made public back to private, while that is still owed.
  const undoRef = useRef<Partial<SportsCard> | null>(null);
  const [stillPublic, setStillPublic] = useState(false);
  const close = useCallback(() => {
    if (!inFlight.current) onClose();
  }, [onClose]);
  const closeRef = useRef(close);
  useEffect(() => {
    cardRef.current = card;
    closeRef.current = close;
  });

  useFocusTrap(dialogRef);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeRef.current();
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // Focus starts on the main button, never the caption: the keyboard stays down until they want it.
  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true });
  }, [asking]);

  useEffect(() => {
    if (status !== "posted") return;
    const timer = window.setTimeout(() => closeRef.current(), POSTED_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  function answer(show: boolean) {
    writeBrowserVisibilityChoice(userId, show);
    // "Show my cards" covers this one too. Saved after the add's own save, never ahead of it.
    if (show && !card.isPublic) {
      void offer.saved.then(() => updateCard(card.id, publicTogglePatch(card, true)).saved).catch(() => undefined);
    }
    setAsking(false);
  }

  function post() {
    // One tap, one post: a second tap while it sends, or after it went up, does nothing.
    if (sending.current) return;
    sending.current = true;
    inFlight.current = true;
    setStatus("posting");
    void queueCardPost(card.id, async () => {
      // The add's save first, so the post carries the stored photo and a card that exists.
      await offer.saved;
      // The card as it is now (they may have switched Public / Private since the add), with the stored photo.
      const before: SportsCard = { ...cardRef.current, photoDataUrl: offer.stored().photoDataUrl };
      let shown = before;
      let postId: string | null = null;
      try {
        if (!before.isPublic) {
          // Private cards stay off the feed: posting is what shows this one. A post that fails puts it back.
          const patch = publicTogglePatch(before, true);
          undoRef.current = Object.fromEntries(Object.keys(patch).map((key) => [key, before[key as keyof SportsCard]])) as Partial<SportsCard>;
          const change = updateCard(card.id, patch);
          try {
            await change.saved;
          } catch (error) {
            // A save that failed outright was put back already. One that timed out may have landed: undo it below.
            if (!isSaveTimeout(error)) undoRef.current = null;
            throw error;
          }
          shown = { ...before, ...patch, photoDataUrl: change.stored?.().photoDataUrl ?? before.photoDataUrl };
        }
        const draft = sharePostFromCard({ isPublic: true, share: true, caption, card: toPublicAttachment(shown) });
        const posted = draft ? await createPost(draft) : null;
        if (posted && !posted.error) postId = posted.postId ?? "posted";
      } catch {
        postId = null;
      }
      if (!postId) {
        // No post went up: the card goes back to how it was. If that fails too, the sheet says it is still public.
        const undo = undoRef.current;
        if (undo) {
          const hidden = await Promise.resolve(updateCard(card.id, undo).saved).then(() => true, () => false);
          if (hidden) undoRef.current = null;
        }
        return { postId: null };
      }
      // The post is up: the card stays public.
      undoRef.current = null;
      const store = shareSessionStore();
      if (postId !== "posted" && store) recordCardPost(store, card.id, postId);
      return { postId };
    }).then((outcome) => {
      inFlight.current = false;
      if (outcome.postId) {
        haptic("add");
        setStatus("posted");
        return;
      }
      sending.current = false;
      setStillPublic(undoRef.current !== null);
      setStatus("failed");
    });
  }

  if (typeof document === "undefined") return null;
  const busy = status === "posting";
  const done = status === "posted";
  return createPortal(
    // Bottom and centered, as the add sheet lays out: "place-items-end" would also send it to the right edge.
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" data-slot="post-it">
      <button
        type="button"
        aria-label={POST_IT_COPY.notNow}
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 bg-black/60 motion-safe:animate-[backdrop-in_260ms_ease-out_both]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full rounded-t-3xl border-t border-zinc-200 bg-[var(--background)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-zinc-900 motion-safe:animate-[sheet-up_300ms_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-[add-fade_200ms_ease-out_both] sm:max-w-sm sm:rounded-3xl sm:border dark:border-white/10 dark:text-zinc-100"
      >
        <div aria-hidden className="mx-auto -mt-1 mb-3 h-1 w-9 rounded-full bg-zinc-300 sm:hidden dark:bg-white/20" />
        {asking ? (
          <div data-post-it="ask">
            <h2 id={titleId} className="text-17 font-semibold tracking-tight">
              {POST_IT_COPY.askTitle}
            </h2>
            <p className="mt-1 text-sm leading-5 text-zinc-500">{POST_IT_COPY.askBody}</p>
            <div className="mt-4 flex flex-col gap-1">
              <button ref={mainRef} type="button" onClick={() => answer(true)} className={mainButton}>
                {POST_IT_COPY.askShow}
              </button>
              <button type="button" onClick={() => answer(false)} className={quietButton}>
                {POST_IT_COPY.askPrivate}
              </button>
            </div>
          </div>
        ) : (
          <div data-post-it="post">
            <h2 id={titleId} className="text-17 font-semibold tracking-tight">
              {POST_IT_COPY.title}
            </h2>
            <div className="mt-3 flex items-start gap-3">
              <div className="w-20 shrink-0">
                <SheetArt card={card} />
                {grade ? <p className="mt-1 text-center text-11 leading-4 break-words text-zinc-500">{grade}</p> : null}
              </div>
              <div className="min-w-0 flex-1">
                <label htmlFor={captionId} className="block text-13 font-medium text-zinc-500">
                  {POST_IT_COPY.caption}
                </label>
                <textarea
                  id={captionId}
                  value={caption}
                  onChange={(event) => setCaption(event.target.value.slice(0, POST_LIMIT))}
                  maxLength={POST_LIMIT}
                  rows={4}
                  disabled={busy || done}
                  aria-describedby={card.isPublic ? undefined : noteId}
                  className="mt-1 block w-full resize-none rounded-2xl border border-zinc-300 bg-transparent px-3 py-2 text-16 leading-6 outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/15 disabled:opacity-60 dark:border-white/12"
                />
              </div>
            </div>
            {card.isPublic ? null : (
              <p id={noteId} className="mt-2 text-13 text-zinc-500">
                {POST_IT_COPY.showsCard}
              </p>
            )}
            <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm">
              {status === "failed" ? (
                <span className="text-rose-600 dark:text-rose-400">{stillPublic ? POST_IT_COPY.failedStillPublic : POST_IT_COPY.failed}</span>
              ) : done ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-200">
                  <span className="grid size-4 place-items-center rounded-full bg-violet-600 text-white">
                    <Check className="size-2.5" strokeWidth={3} aria-hidden />
                  </span>
                  {POST_IT_COPY.posted}
                </span>
              ) : null}
            </p>
            <div className="mt-2 flex flex-col gap-1">
              <button
                ref={mainRef}
                type="button"
                onClick={post}
                aria-disabled={busy || done ? true : undefined}
                className={`${mainButton} ${busy || done ? "opacity-60" : ""}`}
              >
                {busy ? POST_IT_COPY.posting : POST_IT_COPY.post}
              </button>
              <button
                type="button"
                onClick={close}
                aria-disabled={busy ? true : undefined}
                className={`${quietButton} ${busy ? "opacity-60" : ""}`}
              >
                {done ? POST_IT_COPY.done : POST_IT_COPY.notNow}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The card, the same art as its Collection tile: its photo, or the designed stand-in when there is none. */
function SheetArt({ card }: { card: SportsCard }) {
  const source = photoSource(card.photoDataUrl);
  const [state, setState] = useState<{ src: string | null; status: PhotoStatus }>({
    src: card.photoDataUrl,
    status: "loading",
  });
  const status = state.src === card.photoDataUrl ? state.status : "loading";
  const onStatus = useCallback(
    (event: "load" | "error") =>
      setState((current) => ({
        src: card.photoDataUrl,
        status: photoStatusAfter(current.src === card.photoDataUrl ? current.status : "loading", event),
      })),
    [card.photoDataUrl],
  );
  const art = useMemo(() => tileArtCard(card), [card]);
  return <CardSlabArt card={art} index={0} source={source} status={status} onStatus={onStatus} sizes="80px" />;
}
