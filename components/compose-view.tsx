"use client";

import { goBackWithMotion } from "@/components/nav-motion";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Camera, ChartBarBig, ImagePlus, Layers, Plus, X } from "lucide-react";
import { AttachCardField } from "@/components/attach-card-field";
import { Avatar } from "@/components/avatar";
import { ComposePhotoDrafts } from "@/components/compose-photo-drafts";
import { ComposePoll } from "@/components/compose-poll";
import { GifPicker } from "@/components/gif-picker";
import { GifDraft } from "@/components/post-gif";
import { savedVideoDraft, VideoDraftTile } from "@/components/post-video";
import { useVideoDraft } from "@/components/use-video-draft";
import { PhotoFileInputs } from "@/components/photo-file-inputs";
import { usePostPhotos } from "@/components/use-post-photos";
import { useCollection } from "@/components/collection-provider";
import { QuoteComposePreview } from "@/components/quoted-post-embed";
import { MentionTextarea } from "@/components/mention-textarea";
import { CharacterRing } from "@/components/character-ring";
import { signupPath } from "@/lib/auth/safe-next";
import { useSocial } from "@/components/social-provider";
import { takeCompose } from "@/lib/compose-handoff";
import {
  clearComposeDraft,
  composeDraftKey,
  draftThread,
  keepComposeDraft,
  takeComposeDraft,
  type ComposeDraft,
} from "@/lib/social/compose-draft";
import { initials } from "@/lib/format";
import { PHOTO_ACCEPT, PHOTO_HEIC_ERROR, readPhotoFile } from "@/lib/photos";
import { libraryAccept, planMediaPick, postsSupportVideo } from "@/lib/social/videos";
import {
  POST_PHOTO_LIMIT_ERROR,
  POST_PHOTO_SINGLE_ERROR,
  photoAttachFull,
  photoAttachHint,
  postPhotoLimit,
  postsSupportMultipleImages,
} from "@/lib/social/post-photos";
import type { PostGif } from "@/lib/social/gifs";
import { emptyPollDraft, POLL_QUESTION_REQUIRED, pollChoices, pollDraftProblem, type PollDraft } from "@/lib/social/poll-draft";
import { postsSupportPolls } from "@/lib/social/poll-support";
import {
  addSegmentAfter,
  canAddToThread,
  EMPTY_SEGMENT,
  postsSupportGifsAndThreads,
  removeSegment,
  segmentIsEmpty,
  segmentsToPost,
  THREAD_FULL_HINT,
  type ThreadSegment,
} from "@/lib/social/threads";
import { mapPublicCard, PUBLIC_CARD_SELECT } from "@/lib/social/cards";
import { toPublicAttachment } from "@/lib/social/card-posts";
import { shareSessionStore, takeComposeCaption } from "@/lib/social/share-to-feed";
import { QUOTE_EMPTY_ERROR, isQuoteSubmitDisabled, shouldConfirmDiscard, validateQuoteContent } from "@/lib/social/quotes";
import { POST_LIMIT, type PublicCard } from "@/lib/social/types";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import { isOverLimit } from "@/lib/ui/compose-limit";
import { useVisualViewport } from "@/lib/ui/use-keyboard-inset";
import { isUuid } from "@/lib/value/card-value-access";
import { haptic } from "@/lib/ios/haptics";

function readComposerPhoto(file: File) {
  return readPhotoFile(file, 960);
}

export function ComposeView() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const editId = params.get("edit");
  const attachCardParam = params.get("card");
  const quoteParam = params.get("quote");
  const { ready, mode, user, posts, createPost, createThread, updatePost } = useSocial();
  const { cards, ready: cardsReady, syncError } = useCollection();
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const photoSource = useRef<"camera" | "library">("library");
  const started = useRef(false);
  const [body, setBody] = useState("");
  const {
    images,
    photoError,
    limit,
    readingPhoto,
    addFiles,
    removePhoto,
    replaceAll,
    setLimit,
  } = usePostPhotos(readComposerPhoto);
  const photosFull = photoAttachFull(images.length, limit);
  const photoCapHint = photoAttachHint(limit);
  /** The GIF on the post being written. A post has photos or a GIF, not both. */
  const [gif, setGif] = useState<PostGif | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  /** GIFs and threads need their database columns. Until those are there, the buttons stay hidden. */
  const [extrasOn, setExtrasOn] = useState(mode !== "supabase");
  /** Videos need Supabase Storage and the posts.video column. Until then the library takes photos only. */
  const [videoOn, setVideoOn] = useState(false);
  const video = useVideoDraft(user?.id);
  /** A poll on the post being written. A poll post is text only, like X. */
  // ?poll=1 (the home feed's poll button) opens with the poll editor, on a plain new post only.
  const [poll, setPoll] = useState<PollDraft | null>(() =>
    params.has("poll") && !editId && !quoteParam && !attachCardParam ? emptyPollDraft() : null,
  );
  /** Polls need their tables. Until the database has them the button stays hidden. */
  const [pollsOn, setPollsOn] = useState(mode !== "supabase");
  /**
   * Every post of the thread being written. The one at `active` is edited
   * through body, images and gif above, so its slot here is stale until
   * `thread` below reads it back.
   */
  const [segments, setSegments] = useState<ThreadSegment[]>([{ ...EMPTY_SEGMENT }]);
  const [active, setActive] = useState(0);
  const thread = segments.map((segment, index) => (index === active ? { body, images, gif } : segment));
  const first = thread[0] ?? EMPTY_SEGMENT;
  const [cardId, setCardId] = useState("");
  const [externalCard, setExternalCard] = useState<PublicCard | null>(null);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { frame, inset, keyboardOpen } = useVisualViewport();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(48);
  // While the sheet slides in it is transformed, so a fixed toolbar would be
  // placed against the sheet. Until then it rests on the sheet's bottom edge.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const done = window.setTimeout(() => setEntered(true), 260);
    return () => window.clearTimeout(done);
  }, []);
  const editing = posts.find((post) => post.id === editId && post.authorId === user?.id);
  const draftKey = composeDraftKey({ edit: editId, quote: quoteParam, card: attachCardParam });
  // What Back keeps: the latest draft, unless it was posted or discarded.
  const draftRef = useRef<{ key: string | null; draft: ComposeDraft; settled: boolean }>({
    key: draftKey,
    draft: { body: "", images: [], cardId: "", quoteId: null, gif: null, more: [] },
    settled: false,
  });
  const attachedIsOwned = Boolean(
    attachCardParam && cards.some((card) => card.id === attachCardParam),
  );

  useEffect(() => {
    if (!ready || !user || started.current) return;
    started.current = true;
    if (editId) {
      const post = posts.find((item) => item.id === editId && item.authorId === user.id);
      if (post) {
        setBody(post.body);
        replaceAll(post.images?.length ? post.images : post.imageDataUrl ? [post.imageDataUrl] : []);
        setGif(post.gif ?? null);
        return;
      }
    }
    const kept = draftKey ? takeComposeDraft(draftKey) : null;
    // Post it after Add card: a starter caption for that card, only when nothing was typed yet.
    const store = !kept?.body && !quoteParam && attachCardParam ? shareSessionStore() : null;
    const starter = store ? takeComposeCaption(store, attachCardParam) : null;
    const captured = takeCompose();
    const restored = [...(kept?.images ?? []), ...(captured ? [captured] : [])];
    if (kept) {
      if (kept.cardId) setCardId(kept.cardId);
      // A kept thread opens on the post that was being written.
      const held = draftThread(kept, { body: kept.body || starter || "", images: restored });
      const open = held.segments[held.active] ?? EMPTY_SEGMENT;
      setSegments(held.segments);
      setActive(held.active);
      setBody(open.body);
      setGif(open.gif);
      if (open.images.length) replaceAll(open.images);
      return;
    }
    if (starter) setBody(starter);
    if (restored.length) replaceAll(restored);
  }, [attachCardParam, draftKey, editId, posts, quoteParam, ready, replaceAll, user]);

  useEffect(() => {
    draftRef.current.key = draftKey;
    draftRef.current.draft = {
      body: first.body,
      images: [...first.images],
      cardId,
      quoteId,
      gif: first.gif,
      more: thread.slice(1),
      active,
    };
  });

  // Back (the button, the iOS swipe, Android Back) can't wait for a prompt.
  // The draft waits in memory for the next composer in the same mode.
  useEffect(
    () => () => {
      const { key, draft, settled } = draftRef.current;
      if (key && !settled) keepComposeDraft(key, draft);
    },
    [],
  );

  function settleDraft() {
    draftRef.current.settled = true;
    clearComposeDraft();
  }

  useEffect(() => {
    if (!ready || !user || editId || !attachCardParam) return;
    if (attachedIsOwned) {
      setCardId(attachCardParam);
      setExternalCard(null);
      return;
    }
    if (!isUuid(attachCardParam)) return;
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void supabase
        .from("public_cards")
        .select(PUBLIC_CARD_SELECT)
        .eq("id", attachCardParam)
        .maybeSingle()
        .then(({ data }) => {
          if (cancelled || !data) return;
          const mapped = toPublicAttachment(mapPublicCard(data));
          setExternalCard(mapped);
          setCardId(mapped.id);
        });
    }).catch(() => {
      // supabase-js failed to load: no card attached, as when the card is missing.
    });
    return () => {
      cancelled = true;
    };
  }, [attachCardParam, attachedIsOwned, editId, ready, user]);

  useEffect(() => {
    if (!ready || !user || editId || !quoteParam) return;
    const original = posts.find((post) => post.id === quoteParam);
    if (!original) {
      setQuoteId(null);
      setError("That post is unavailable.");
      return;
    }
    setQuoteId(quoteParam);
    setError(null);
  }, [editId, posts, quoteParam, ready, user]);

  useEffect(() => {
    if (ready && !user) {
      const search = params.toString();
      router.replace(signupPath(search ? `${pathname}?${search}` : pathname));
    }
  }, [pathname, params, ready, router, user]);

  useEffect(() => {
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void postsSupportMultipleImages(supabase).then((ok) => {
        if (!cancelled) setLimit(postPhotoLimit(ok));
      });
      void postsSupportGifsAndThreads(supabase).then((ok) => {
        if (!cancelled) setExtrasOn(ok);
      });
      void postsSupportVideo(supabase).then((ok) => {
        if (!cancelled) setVideoOn(ok);
      });
      void postsSupportPolls(supabase).then((ok) => {
        if (!cancelled) setPollsOn(ok);
      });
    }).catch(() => {
      // supabase-js failed to load: the photo limit stays at its default.
    });
    return () => {
      cancelled = true;
    };
  }, [setLimit]);

  /** Write a different post of the thread. `list` is the thread as it should be stored. */
  function activate(index: number, list: ThreadSegment[] = thread) {
    const next = list[index];
    if (!next) return;
    setSegments(list);
    setActive(index);
    setBody(next.body);
    replaceAll(next.images);
    setGif(next.gif);
    setPickerOpen(false);
    setError(null);
    requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
  }

  function addPost() {
    const list = addSegmentAfter(thread, active);
    if (list.length === thread.length) return;
    activate(active + 1, list);
  }

  function dropPost(index: number) {
    const next = removeSegment(thread, index, active);
    activate(next.active, next.segments);
  }

  /** A library pick: photos, or one video. Never both, and never with a GIF. */
  function pickFromLibrary(files: File[]) {
    const plan = planMediaPick(files, {
      photos: images.length,
      hasVideo: video.active || Boolean(editing?.video),
      hasGif: Boolean(gif),
      videoAllowed: videoOn && !editing,
      threaded: thread.length > 1,
    });
    if (plan.kind === "none") return;
    if (plan.kind === "error") {
      video.setError(plan.message);
      return;
    }
    video.setError(null);
    if (plan.kind === "video") void video.pick(plan.file);
    else void addFiles(plan.files);
  }

  function openCamera() {
    if (gif || video.active || poll) return;
    if (photoAttachFull(images.length, limit)) return;
    photoSource.current = "camera";
    cameraRef.current?.click();
  }

  function openLibrary() {
    if (gif || video.active || poll) return;
    if (photoAttachFull(images.length, limit)) return;
    photoSource.current = "library";
    libraryRef.current?.click();
  }

  function retryPhoto() {
    if (photoSource.current === "camera") openCamera();
    else openLibrary();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (thread.some((segment) => isOverLimit(segment.body, POST_LIMIT))) return;
    const selected = cards.find((card) => card.id === cardId);
    const source =
      selected ?? (externalCard?.id === cardId ? externalCard : null);
    const card: PublicCard | null = source ? toPublicAttachment(source) : null;
    const image = images[0] ?? null;
    const drafts = editing ? [{ body, images, gif }] : segmentsToPost(thread);
    const lead = drafts[0] ?? EMPTY_SEGMENT;
    // The finished upload. Post stays off while one is still going.
    const leadVideo = editing ? null : video.draft.video;
    if (video.busy) return;

    if (poll && !editing) {
      // A poll is one post, never a quote: it goes out through the single-post save below.
      const problem = !body.trim() ? POLL_QUESTION_REQUIRED : pollDraftProblem(poll);
      if (problem) {
        setError(problem);
        return;
      }
    } else if (quoteId) {
      const quoteError = validateQuoteContent({
        body: lead.body,
        imageDataUrl: lead.images[0] ?? lead.gif?.still ?? leadVideo?.poster ?? null,
        card,
      });
      if (quoteError) {
        setError(quoteError);
        return;
      }
      if (!posts.some((post) => post.id === quoteId)) {
        setError("That post is unavailable.");
        return;
      }
    } else if (segmentIsEmpty(lead) && !card && !leadVideo) {
      setError(
        drafts.length > 1
          ? "Write the first post of the thread."
          : "Write something, add a photo, or attach a card.",
      );
      return;
    }

    setSending(true);
    // The card and the quote go on the first post. Every post keeps its own photos or GIF.
    const inputs = drafts.map((draft, index) => ({
      body: draft.body,
      imageDataUrl: draft.images[0] ?? null,
      images: draft.images,
      gif: draft.gif,
      video: index === 0 ? leadVideo : null,
      card: index === 0 ? card : null,
      quotedPostId: index === 0 ? quoteId : null,
    }));
    const result = editing
      ? await updatePost(editing.id, { body, imageDataUrl: image, images, gif, video: editing.video ?? null })
      : inputs.length > 1
        ? await createThread(inputs)
        : await createPost({ ...inputs[0]!, poll });
    setSending(false);
    if (result.error) {
      // A failed save deleted the uploaded video too: clear the tile so it's added again.
      if ("videoRemoved" in result && result.videoRemoved) video.remove();
      setError(result.error === QUOTE_EMPTY_ERROR ? QUOTE_EMPTY_ERROR : result.error);
      return;
    }
    video.posted();
    if (!editing) haptic("post");
    settleDraft();
    router.push(editing ? `/posts/${editing.id}` : "/");
  }

  const loading = !ready || !user;

  // Keep the line being typed above the toolbar. The textarea grows, so the body scrolls.
  useLayoutEffect(() => {
    const field = textRef.current;
    const scroller = scrollRef.current;
    if (!field || !scroller || document.activeElement !== field) return;
    if (field.selectionEnd !== field.value.length) return;
    // On phones the toolbar floats over the end of the body, so its top edge is the limit.
    const floor = Math.min(
      scroller.getBoundingClientRect().bottom,
      toolbarRef.current?.getBoundingClientRect().top ?? Infinity,
    );
    const hidden = field.getBoundingClientRect().bottom - floor + 12;
    if (hidden > 0) scroller.scrollTop += hidden;
  }, [active, body, frame?.height, inset]);

  // The toolbar floats over the body on phones, so the body ends with room for it.
  useLayoutEffect(() => {
    const height = toolbarRef.current?.offsetHeight;
    if (height) setToolbarHeight(height);
  }, [extrasOn, inset, keyboardOpen, loading, photosFull]);

  /** X-style: a tap anywhere in the empty part of the body goes to the text. */
  function focusFromBody(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, img, [role='listbox'], [role='option']")) return;
    const field = textRef.current;
    if (!field || document.activeElement === field) return;
    field.focus({ preventScroll: true });
    const end = field.value.length;
    field.setSelectionRange(end, end);
  }

  const ownedAttachment = cards.find((card) => card.id === cardId);
  const attachedPreview = editing
    ? null
    : ownedAttachment
      ? toPublicAttachment(ownedAttachment)
      : externalCard?.id === cardId
        ? externalCard
        : null;

  const overLimit = thread.some((segment) => isOverLimit(segment.body, POST_LIMIT));
  const videoReady = video.draft.phase === "ready" && Boolean(video.draft.video);
  const pollReady = Boolean(poll) && Boolean(body.trim()) && !pollDraftProblem(poll!);
  const canPost = !overLimit && !video.busy && (poll && !editing
    ? pollReady && !sending
    : quoteId
    ? !isQuoteSubmitDisabled({
        body: first.body,
        imageDataUrl: first.images[0] ?? first.gif?.still ?? video.draft.video?.poster ?? null,
        card: attachedPreview,
      }) && !sending && !readingPhoto
    : (!segmentIsEmpty(first) || Boolean(cardId) || videoReady || Boolean(editing?.video)) && !sending && !readingPhoto);
  const threaded = thread.length > 1;
  const canThread = extrasOn && !editing;
  const threadFull = !canAddToThread(thread.length);
  // A video goes on a single post for now, so a post with one can't start a thread.
  const canAddPost =
    canThread && !threadFull && !video.active && !poll && !segmentIsEmpty(thread[active] ?? EMPTY_SEGMENT);
  // A poll goes on a single post with text only: no photos, GIF, video, card or quote.
  const canPoll = pollsOn && !editing && !threaded && !quoteId;
  const pollBlocked =
    // An attached card always sets cardId, so that covers the card too.
    images.length > 0 || Boolean(gif) || video.active || readingPhoto || Boolean(cardId);

  function leave() {
    leaveCompose(router);
  }

  function discard() {
    settleDraft();
    leave();
  }

  function onCancel() {
    if (
      shouldConfirmDiscard({
        body: thread.map((segment) => segment.body).join(""),
        imageDataUrl: thread.map((segment) => segment.images[0] ?? segment.gif?.still ?? null).find(Boolean) ?? null,
        // A picked video or a poll with a choice typed counts like a card: worth asking before it's thrown away.
        hasCard: Boolean(attachedPreview) || video.active || Boolean(poll && pollChoices(poll).some(Boolean)),
      })
    ) {
      setConfirmDiscard(true);
      return;
    }
    leave();
  }

  const showCardButton = !editing && !externalCard;
  // A poll post carries no card, so the card button rests while a poll is on.
  const cardsUsable = cardsReady && !syncError && !poll;

  return (
    <ComposeSheet
      frame={frame}
      label={editing ? "Edit post" : threaded ? "New thread" : quoteId ? "Quote post" : "New post"}
      onDismiss={loading ? leave : onCancel}
      onEntered={() => setEntered(true)}
      initialFocus={textRef}
      overlay={
        confirmDiscard ? (
          <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:items-center md:pb-3">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="discard-post-title"
              className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl motion-safe:animate-[composer-in_200ms_cubic-bezier(0.2,0.7,0.2,1)_backwards] dark:bg-zinc-900"
            >
              <h2 id="discard-post-title" className="text-lg font-semibold tracking-tight">
                Discard post?
              </h2>
              <p className="mt-1 text-sm text-zinc-500">
                {threaded ? "Every post in this thread goes with it." : "Your text, photos and card go with it."}
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={discard}
                  className="min-h-11 rounded-full bg-rose-600 text-15 font-semibold text-white active:bg-rose-700"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="min-h-11 rounded-full border border-zinc-300 text-15 font-semibold active:bg-zinc-100 dark:border-white/15 dark:active:bg-white/5"
                >
                  Keep editing
                </button>
              </div>
            </div>
          </div>
        ) : null
      }
    >
      {loading ? (
        <>
          <ComposeTopRow onCancel={leave}>
            <button type="button" disabled className={POST_PILL}>
              Post
            </button>
          </ComposeTopRow>
          <ComposeSkeletonBody />
        </>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <ComposeTopRow onCancel={onCancel}>
            <button type="submit" disabled={!canPost} className={POST_PILL}>
              {sending
                ? editing
                  ? "Saving…"
                  : "Posting…"
                : editing
                  ? "Save"
                  : threaded
                    ? "Post all"
                    : quoteId
                      ? "Quote"
                      : "Post"}
            </button>
          </ComposeTopRow>

          <div
            ref={scrollRef}
            data-slot="compose-body"
            onClick={focusFromBody}
            className="min-h-0 flex-1 cursor-text overflow-y-auto overscroll-contain px-4 pt-3 pb-6"
          >
            {thread.map((segment, index) => {
              const last = index === thread.length - 1;
              if (index !== active) {
                return (
                  <ThreadDraftRow
                    key={`post-${index}`}
                    index={index}
                    segment={segment}
                    user={user}
                    last={last}
                    note={index === 0 ? (quoteId ? "Quote attached" : attachedPreview ? "Card attached" : null) : null}
                    onEdit={() => activate(index)}
                    onRemove={() => dropPost(index)}
                  />
                );
              }
              return (
                <div key={`post-${index}`} data-thread-post={index} className="relative flex gap-3">
                  <div className="flex shrink-0 flex-col items-center">
                    <Avatar
                      name={user.displayName}
                      image={user.avatarDataUrl}
                      accent={user.accent}
                      className="h-10 w-10 shrink-0"
                    />
                    {last ? null : <ThreadLine />}
                  </div>
                  <div className={`min-w-0 flex-1 ${last ? "" : "pb-4"}`}>
                    <MentionTextarea
                      ref={textRef}
                      value={body}
                      onChange={setBody}
                      maxLength={POST_LIMIT}
                      rows={1}
                      autoGrow
                      autoFocus
                      menu="inline"
                      placeholder={index > 0 ? "Add another post" : quoteId ? "Add a comment" : poll ? "Ask a question" : "What's happening?"}
                      className={`block w-full resize-none overflow-hidden bg-transparent pt-2 text-17 leading-6 caret-[#7C3AED] outline-none placeholder:text-zinc-500 ${threaded ? "pr-10" : ""}`}
                    />
                    {error ? <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p> : null}
                    {photoError ? (
                      <div role="alert" className="mt-3 space-y-2">
                        <p className="text-sm text-rose-600 dark:text-rose-400">{photoError}</p>
                        {photoError === PHOTO_HEIC_ERROR ||
                        photoError === POST_PHOTO_LIMIT_ERROR ||
                        photoError === POST_PHOTO_SINGLE_ERROR ? null : (
                          <button
                            type="button"
                            onClick={retryPhoto}
                            className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-violet-700 dark:text-violet-300"
                          >
                            Try again
                          </button>
                        )}
                      </div>
                    ) : null}
                    {video.draft.error ? (
                      <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-400">
                        {video.draft.error}
                      </p>
                    ) : null}
                    <ComposePhotoDrafts images={images} onRemove={removePhoto} />
                    {gif ? <GifDraft gif={gif} onRemove={() => setGif(null)} /> : null}
                    {editing?.video ? <VideoDraftTile draft={savedVideoDraft(editing.video)} /> : null}
                    {!editing ? <VideoDraftTile draft={video.draft} onRemove={video.remove} /> : null}
                    {poll && index === 0 && !editing ? (
                      <ComposePoll
                        draft={poll}
                        onChange={(next) => {
                          setPoll(next);
                          setError(null);
                        }}
                        onRemove={() => {
                          setPoll(null);
                          setError(null);
                          requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
                        }}
                      />
                    ) : null}
                    {readingPhoto ? <p className="mt-2 text-sm text-zinc-500">Reading photo…</p> : null}
                    {quoteId && index === 0 ? (
                      <div className="mt-3 w-full">
                        <QuoteComposePreview
                          quotedPostId={quoteId}
                          onRemove={() => {
                            setQuoteId(null);
                            router.replace("/compose", { scroll: false });
                          }}
                        />
                      </div>
                    ) : null}
                    {attachedPreview && index === 0 ? (
                      <ComposeCardPreview
                        card={attachedPreview}
                        onRemove={() => {
                          setCardId("");
                          setExternalCard(null);
                        }}
                      />
                    ) : null}
                    {threaded ? (
                      <button
                        type="button"
                        onClick={() => dropPost(index)}
                        aria-label={`Remove post ${index + 1}`}
                        className="absolute top-0 -right-2 grid h-11 w-11 place-items-center rounded-full text-zinc-500 active:bg-zinc-100 dark:active:bg-white/5"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div aria-hidden className="md:hidden" style={{ height: toolbarHeight }} />
          </div>

          <div
            ref={toolbarRef}
            data-slot="compose-toolbar"
            data-keyboard={keyboardOpen ? "open" : "closed"}
            style={{ bottom: entered ? inset : 0 }}
            className={`${entered ? "fixed" : "absolute"} inset-x-0 z-[61] shrink-0 border-t-[0.5px] border-zinc-300 bg-white md:static md:z-auto md:border-t md:border-zinc-200 dark:border-white/15 dark:bg-[#09090B] md:dark:border-white/10 ${
              keyboardOpen ? "" : "pb-[env(safe-area-inset-bottom)]"
            }`}
          >
            {pickerOpen && showCardButton && cardsReady && !syncError ? (
              <div
                id="compose-card-picker"
                className="absolute inset-x-2 bottom-full mb-2 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl motion-safe:animate-[composer-in_180ms_cubic-bezier(0.2,0.7,0.2,1)_backwards] dark:border-white/10 dark:bg-zinc-900"
              >
                <div className="flex items-center justify-between py-1 pr-1 pl-4">
                  <p className="text-13 font-semibold text-zinc-500">Attach a card</p>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    aria-label="Close card list"
                    className="grid h-11 w-11 place-items-center rounded-full text-zinc-500 active:bg-zinc-100 dark:active:bg-white/5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto overscroll-contain pb-1">
                  <AttachCardField
                    variant="list"
                    cards={cards}
                    value={cardId}
                    onChange={(id) => {
                      setCardId(id);
                      setPickerOpen(false);
                    }}
                  />
                </div>
              </div>
            ) : null}
            {photosFull ? (
              <div className="px-3 pt-1.5">
                <span id="compose-photo-cap" className="block px-1 pb-1 text-xs text-zinc-500">
                  {photoCapHint}
                </span>
              </div>
            ) : null}
            {canThread && threadFull ? (
              <div className="px-3 pt-1.5">
                <span id="compose-thread-cap" className="block px-1 pb-1 text-xs text-zinc-500">
                  {THREAD_FULL_HINT}
                </span>
              </div>
            ) : null}
            <div className="flex h-12 items-center px-1.5">
              <PhotoFileInputs
                cameraRef={cameraRef}
                libraryRef={libraryRef}
                libraryMultiple
                libraryAccept={libraryAccept(PHOTO_ACCEPT, videoOn && !editing)}
                onPick={(file) => {
                  if (file) pickFromLibrary([file]);
                }}
                onPickMany={pickFromLibrary}
              />
              <button
                type="button"
                aria-label="Photo library"
                disabled={photosFull || Boolean(gif) || video.active || Boolean(editing?.video) || Boolean(poll)}
                aria-describedby={photosFull ? "compose-photo-cap" : undefined}
                onClick={openLibrary}
                className={TOOL_BUTTON}
              >
                <ImagePlus className="h-[22px] w-[22px]" />
              </button>
              <button
                type="button"
                aria-label="Camera"
                disabled={photosFull || Boolean(gif) || video.active || Boolean(editing?.video) || Boolean(poll)}
                aria-describedby={photosFull ? "compose-photo-cap" : undefined}
                onClick={openCamera}
                className={TOOL_BUTTON}
              >
                <Camera className="h-[22px] w-[22px]" />
              </button>
              {extrasOn ? (
                <button
                  type="button"
                  aria-label="Add a GIF"
                  disabled={Boolean(gif) || images.length > 0 || readingPhoto || video.active || Boolean(editing?.video) || Boolean(poll)}
                  onClick={() => {
                    void GifPicker.preload().catch(() => {});
                    setPickerOpen(false);
                    setGifOpen(true);
                  }}
                  className={TOOL_BUTTON}
                >
                  <GifGlyph />
                </button>
              ) : null}
              {canPoll && active === 0 ? (
                <button
                  type="button"
                  aria-label={poll ? "Poll added" : "Add a poll"}
                  aria-pressed={Boolean(poll)}
                  disabled={Boolean(poll) || pollBlocked}
                  onPointerDown={ComposePoll.warm}
                  onClick={() => {
                    setPickerOpen(false);
                    setPoll(emptyPollDraft());
                    setError(null);
                  }}
                  className={TOOL_BUTTON}
                >
                  <ChartBarBig className="h-[22px] w-[22px]" />
                </button>
              ) : null}
              {showCardButton && active === 0 ? (
                <button
                  type="button"
                  aria-label="Attach a card"
                  aria-expanded={pickerOpen && cardsUsable}
                  aria-controls={pickerOpen && cardsUsable ? "compose-card-picker" : undefined}
                  disabled={!cardsUsable}
                  onClick={() => setPickerOpen((open) => !open)}
                  className={TOOL_BUTTON}
                >
                  <Layers className="h-[22px] w-[22px]" />
                </button>
              ) : null}
              <div className="ml-auto flex items-center pr-1.5">
                <CharacterRing length={body.length} limit={POST_LIMIT} />
                <span className="sr-only" aria-live="polite">
                  {body.length}/{POST_LIMIT}
                </span>
                {canThread ? (
                  <>
                    <span aria-hidden className="mr-1 ml-3 h-6 w-px bg-zinc-200 dark:bg-white/15" />
                    <button
                      type="button"
                      aria-label="Add another post"
                      aria-describedby={threadFull ? "compose-thread-cap" : undefined}
                      disabled={!canAddPost}
                      onClick={addPost}
                      className={TOOL_BUTTON}
                    >
                      <Plus className="h-[22px] w-[22px]" />
                    </button>
                  </>
                ) : (
                  <span aria-hidden className="w-1" />
                )}
              </div>
            </div>
          </div>
          {gifOpen ? (
            <GifPicker
              onPick={(picked) => {
                setGif(picked);
                setGifOpen(false);
                requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
              }}
              onClose={() => setGifOpen(false)}
            />
          ) : null}
        </form>
      )}
    </ComposeSheet>
  );
}

/** "GIF" in a small rounded box, the way a phone keyboard labels it. Sized with the other tool icons. */
function GifGlyph() {
  return (
    <span
      aria-hidden="true"
      className="rounded-[5px] border-[1.5px] border-current px-[3px] font-mono text-11 leading-[15px] font-semibold"
    >
      GIF
    </span>
  );
}

/** The line that joins one post of a thread to the next. */
function ThreadLine() {
  return <span aria-hidden data-thread-line="" className="mt-1 w-0.5 flex-1 rounded-full bg-zinc-200 dark:bg-white/15" />;
}

/** A post of the thread that is not being written right now. A tap brings it back. */
function ThreadDraftRow({
  index,
  segment,
  user,
  last,
  note,
  onEdit,
  onRemove,
}: {
  index: number;
  segment: ThreadSegment;
  user: { displayName: string; avatarDataUrl: string | null; accent: string };
  last: boolean;
  note: string | null;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const media = segment.gif ? [segment.gif.still] : segment.images;
  return (
    <div data-thread-post={index} className="relative flex gap-3">
      <div className="flex shrink-0 flex-col items-center opacity-60">
        <Avatar
          name={user.displayName}
          image={user.avatarDataUrl}
          accent={user.accent}
          expandable={false}
          className="h-10 w-10 shrink-0"
        />
        {last ? null : <ThreadLine />}
      </div>
      <div className={`min-w-0 flex-1 ${last ? "" : "pb-4"}`}>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit post ${index + 1}`}
          className="block min-h-11 w-full pt-2 pr-10 text-left"
        >
          <span className="line-clamp-3 text-17 leading-6 break-words whitespace-pre-wrap text-zinc-500">
            {segment.body.trim() || (media.length ? "" : "Empty post")}
          </span>
          {media.length ? (
            <span className="mt-2 flex gap-1.5">
              {media.map((src, item) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${item}-${src.slice(0, 48)}`}
                  src={src}
                  alt=""
                  className="h-12 w-12 rounded-lg bg-zinc-900 object-contain opacity-70"
                />
              ))}
            </span>
          ) : null}
          {note ? <span className="mt-1 block text-13 text-zinc-500">{note}</span> : null}
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove post ${index + 1}`}
          className="absolute top-0 -right-2 grid h-11 w-11 place-items-center rounded-full text-zinc-500 active:bg-zinc-100 dark:active:bg-white/5"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const POST_PILL =
  "hit-44 h-8 rounded-full bg-[#7C3AED] px-4 text-15 font-semibold text-white transition-colors active:bg-[#5B21B6] disabled:opacity-50";

const TOOL_BUTTON =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#7C3AED] transition-colors active:bg-violet-500/10 disabled:opacity-40 dark:text-[#A78BFA]";

type NavRouter = ReturnType<typeof useRouter>;

function leaveCompose(router: NavRouter) {
  if (typeof window !== "undefined" && window.history.length > 1) {
    goBackWithMotion(() => router.back());
    return;
  }
  router.push("/");
}

const subscribeNothing = () => () => {};

/** True after hydration, so the portal never renders on the server. */
function useMounted() {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

/**
 * The composer as a full-screen sheet on phones and a centred modal from md.
 * Portaled to <body> so no transformed ancestor (the page's view transition,
 * the swipe-back) can trap it. It is sized to the visual viewport, so its last
 * child, the toolbar, rests on the keyboard. The entrance animation fills
 * backwards only: once it ends nothing above the toolbar is transformed.
 */
function ComposeSheet({
  frame,
  label,
  onDismiss,
  onEntered,
  initialFocus,
  overlay,
  children,
}: {
  frame: { top: number; height: number } | null;
  label: string;
  onDismiss: () => void;
  onEntered: () => void;
  initialFocus: React.RefObject<HTMLTextAreaElement | null>;
  overlay: React.ReactNode;
  children: React.ReactNode;
}) {
  const mounted = useMounted();
  const dismiss = useEffectEvent(onDismiss);

  useEffect(() => {
    const html = document.documentElement;
    const page = document.body;
    const before = [html.style.overflow, page.style.overflow] as const;
    html.style.overflow = "hidden";
    page.style.overflow = "hidden";
    return () => {
      html.style.overflow = before[0];
      page.style.overflow = before[1];
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) dismiss();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (mounted) initialFocus.current?.focus({ preventScroll: true });
  }, [initialFocus, mounted]);

  // Closing by Back unmounts the sheet with the field focused. Let go of it
  // while it is still in the page, so the keyboard closes and the page
  // underneath isn't left offset.
  useLayoutEffect(
    () => () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest("[data-compose-sheet]")) active.blur();
    },
    [],
  );

  if (!mounted) return null;
  return createPortal(
    <div
      data-compose-sheet=""
      className="fixed inset-x-0 top-0 z-[60] h-dvh md:flex md:items-center md:justify-center md:bg-black/50 md:p-6"
      style={frame ? { top: frame.top, height: frame.height } : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) onEntered();
        }}
        className="relative flex h-full w-full flex-col bg-white text-zinc-900 motion-safe:animate-[composer-in_220ms_cubic-bezier(0.2,0.7,0.2,1)_backwards] md:h-auto md:max-h-full md:min-h-[22rem] md:max-w-lg md:rounded-2xl md:shadow-2xl dark:bg-[#09090B] dark:text-zinc-100 md:dark:ring-1 md:dark:ring-white/10"
      >
        {children}
      </div>
      {overlay}
    </div>,
    document.body,
  );
}

function ComposeTopRow({ onCancel, children }: { onCancel: () => void; children: React.ReactNode }) {
  return (
    <div className="box-content flex h-11 shrink-0 items-center justify-between pt-[env(safe-area-inset-top)] pr-4 pl-2 md:h-14 md:pt-0">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 rounded-full px-2 text-15 text-zinc-700 active:opacity-60 dark:text-zinc-300"
      >
        Cancel
      </button>
      {children}
    </div>
  );
}

function ComposeSkeletonBody() {
  return (
    <div aria-hidden className="flex gap-3 px-4 pt-3">
      <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2.5 pt-3">
        <div className="skeleton-shimmer h-3.5 w-3/4 rounded-full" />
        <div className="skeleton-shimmer h-3.5 w-1/2 rounded-full" />
      </div>
    </div>
  );
}

/** Before the search params resolve: the sheet's frame, drawn in place, no header or tabs. */
export function ComposeFallback() {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white md:hidden dark:bg-[#09090B]">
      <div className="box-content flex h-11 shrink-0 items-center justify-between pt-[env(safe-area-inset-top)] pr-4 pl-4">
        <span className="text-15 text-zinc-700 dark:text-zinc-300">Cancel</span>
        <span className="flex h-8 items-center rounded-full bg-[#7C3AED] px-4 text-15 font-semibold text-white opacity-50">
          Post
        </span>
      </div>
      <ComposeSkeletonBody />
    </div>
  );
}

function ComposeCardPreview({
  card,
  onRemove,
}: {
  card: PublicCard;
  onRemove: () => void;
}) {
  const grade = card.grade?.trim();
  return (
    <div className="relative mt-3 overflow-hidden rounded-2xl border border-zinc-200 dark:border-white/10">
      {card.photoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.photoDataUrl} alt="" className="max-h-80 w-full bg-zinc-900 object-contain" />
      ) : (
        <div
          className="grid h-36 place-items-center text-lg font-semibold text-white"
          style={{ background: `linear-gradient(160deg, ${card.accent}, #18181b)` }}
        >
          {initials(card.playerName)}
        </div>
      )}
      <div className="px-3 py-2 pr-12">
        <p className="truncate text-sm font-semibold">{card.playerName}</p>
        <p className="truncate text-xs text-zinc-500">
          {card.year} {card.setBrand}
          {card.cardNumber ? ` · #${card.cardNumber}` : ""}
          {grade ? ` · ${grade}` : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove card"
        className="group absolute top-0 right-0 grid h-11 w-11 place-items-center rounded-full text-white"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-black/70 group-active:bg-black/80">
          <X className="h-4 w-4" />
        </span>
      </button>
    </div>
  );
}
