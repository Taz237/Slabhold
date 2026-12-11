"use client";

import { useSheetDrag } from "@/lib/ui/use-sheet-drag";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Download, Link2, Share, Smartphone, X } from "lucide-react";
import { copyText } from "@/components/share-button";
import { shareUrl, type ShareTarget } from "@/components/share-sheet";
import { trackEvent } from "@/lib/analytics";
import { shareFunction } from "@/lib/ios/share";
import { xIntentUrl } from "@/lib/share/links";
import { shareImage } from "@/lib/share/share-image";
import { isShareAbort } from "@/lib/share/sheet";

/*
 * The fallback share sheet (Post on X, Copy link, Save image). It only draws
 * after a tap, so it is its own chunk (components/share-sheet.tsx).
 */

function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M17.75 3h3.07l-6.71 7.67L22 21h-6.18l-4.84-6.33L5.44 21H2.37l7.18-8.2L2 3h6.33l4.38 5.79L17.75 3Zm-1.08 16.2h1.7L7.4 4.72H5.58l11.09 14.48Z" />
    </svg>
  );
}

const rowClass =
  "tap-fade flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 text-left text-15 font-semibold transition-colors hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none dark:hover:bg-white/[0.06] dark:focus-visible:bg-white/[0.06]";

const iconWell = "grid h-10 w-10 shrink-0 place-items-center rounded-full";

export function ShareSheet({ target, onClose }: { target: ShareTarget; onClose: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Swipe down to close; the backdrop and Close slide it away first. */
  const dismiss = useSheetDrag(dialogRef, rootRef, onClose);
  const onCloseRef = useRef(onClose);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [story, setStory] = useState<"idle" | "loading" | "failed">("idle");
  const url = shareUrl(target.path);
  // The phone's own sheet for the link. Only offered when this sheet opened first.
  const nativeShare = target.sheetFirst ? shareFunction() : undefined;

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    // Capture phase, so Escape closes only this sheet and not one underneath it.
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [])];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  async function onCopy() {
    const ok = await copyText(url);
    setCopied(ok ? "copied" : "failed");
    if (ok) trackEvent("share", { source: target.source, method: "copy" });
  }

  async function onShareLink() {
    if (!nativeShare) return;
    try {
      await nativeShare({ title: target.title, text: target.text, url });
      trackEvent("share", { source: target.source, method: "native" });
      onCloseRef.current();
    } catch (error) {
      // Cancel leaves the sheet open. Anything else: the link is still one tap away.
      if (!isShareAbort(error)) void onCopy();
    }
  }

  /** The 1080×1920 image, handed to the phone's sheet (Save Image, Instagram) or saved as a file. */
  async function onStory() {
    const src = target.storyPath;
    if (!src || story === "loading") return;
    setStory("loading");
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error("story");
      const blob = await response.blob();
      await shareImage({
        blob,
        filename: target.storyFilename ?? "slabhold-story.png",
        title: target.title,
        src,
        source: target.source,
      });
      setStory("idle");
    } catch {
      setStory("failed");
    }
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={rootRef}
      className="backdrop-in fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center"
      onClick={dismiss}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="sheet-slide w-full rounded-t-3xl border-t border-zinc-200 bg-[var(--background)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-zinc-900 shadow-2xl sm:max-w-sm sm:rounded-3xl sm:border dark:border-white/10 dark:text-zinc-100"
      >
        <div aria-hidden className="mx-auto mb-1 h-1 w-9 rounded-full bg-zinc-300 sm:hidden dark:bg-white/20" />
        <div className="flex items-center justify-between gap-3 px-2 pt-1">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight">
              Share
            </h2>
            <p className="truncate text-13 text-zinc-500">{target.title}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={dismiss}
            aria-label="Close"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="mt-1">
          {nativeShare ? (
            <li>
              <button type="button" data-share-link="" onClick={() => void onShareLink()} className={rowClass}>
                <span className={`${iconWell} bg-violet-600 text-white`}>
                  <Share aria-hidden className="h-4 w-4" />
                </span>
                Share link
              </button>
            </li>
          ) : null}
          <li>
            <a
              href={xIntentUrl({ text: target.text, url })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent("share", { source: target.source, method: "x" })}
              className={rowClass}
            >
              <span className={`${iconWell} bg-zinc-950 text-white dark:bg-white dark:text-zinc-950`}>
                <XLogo className="h-4 w-4" />
              </span>
              Post on X
            </a>
          </li>
          <li>
            <button type="button" onClick={() => void onCopy()} className={rowClass}>
              <span className={`${iconWell} bg-violet-500/15 text-violet-700 dark:text-[#A78BFA]`}>
                {copied === "copied" ? <Check aria-hidden className="h-4 w-4" /> : <Link2 aria-hidden className="h-4 w-4" />}
              </span>
              {copied === "copied" ? "Link copied" : "Copy link"}
            </button>
          </li>
          {target.imagePath ? (
            <li>
              <a
                href={target.imagePath}
                download
                onClick={() => trackEvent("share", { source: target.source, method: "image" })}
                className={rowClass}
              >
                <span className={`${iconWell} bg-violet-500/15 text-violet-700 dark:text-[#A78BFA]`}>
                  <Download aria-hidden className="h-4 w-4" />
                </span>
                <span className="flex flex-col">
                  Save image
                  <span className="text-xs font-normal text-zinc-500">Sized for Instagram</span>
                </span>
              </a>
            </li>
          ) : null}
          {target.storyPath ? (
            <li>
              <button
                type="button"
                data-share-story=""
                aria-busy={story === "loading"}
                onClick={() => void onStory()}
                className={rowClass}
              >
                <span className={`${iconWell} bg-violet-500/15 text-violet-700 dark:text-[#A78BFA]`}>
                  <Smartphone aria-hidden className="h-4 w-4" />
                </span>
                <span className="flex flex-col">
                  {story === "loading" ? "Making your Story" : "Save for Stories"}
                  <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">Tall image for Instagram and TikTok</span>
                </span>
              </button>
            </li>
          ) : null}
        </ul>
        <p role="status" className="min-h-5 px-3 text-xs text-zinc-500">
          {copied === "failed"
            ? "Couldn't copy. Press and hold the link to copy it."
            : story === "failed"
              ? "Couldn't make the Story image. Try again."
              : ""}
        </p>
      </div>
      {copied === "copied" ? (
        <p
          role="status"
          data-share-toast=""
          className="pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 z-[71] -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white shadow-lg motion-safe:animate-[pill-in_260ms_cubic-bezier(0.2,0.7,0.2,1)_both] dark:bg-zinc-100 dark:text-zinc-950"
        >
          Link copied
        </p>
      ) : null}
    </div>,
    document.body,
  );
}
