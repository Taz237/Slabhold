"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ban, Ellipsis, Flag, Tag, VolumeX, X } from "lucide-react";
import { MenuSheet, MenuSheetIcon, menuSheetItem } from "@/components/menu-sheet";
import { useSocial } from "@/components/social-provider";
import {
  blockAccount,
  muteAccount,
  submitReport,
  unblockAccount,
  unmuteAccount,
} from "@/lib/safety/actions";
import { REPORT_REASON_CHOICES, SAFETY_ACTION_FAILED, type ReportTargetType } from "@/lib/safety/report";

const SAFETY_ACTIONS = { blockAccount, muteAccount, submitReport, unblockAccount, unmuteAccount };

/** A server action that rejected (offline, or a deploy mid-request). */
const ACTION_FAILED = { ok: false as const, error: SAFETY_ACTION_FAILED };

export function SafetyMenu({
  targetType,
  targetId,
  reportedUserId,
  username,
  askPriceHref,
  extraItem,
  reportOnly = false,
  onPhoto = false,
  actions,
}: {
  targetType: ReportTargetType;
  targetId: string;
  reportedUserId: string;
  username: string;
  /** A post with a card: the first item opens a DM with "How much?" ready to send. */
  askPriceHref?: string;
  /** A row drawn after Ask price, e.g. Share to Story on a post. Gets the menu's close. */
  extraItem?: (close: () => void) => ReactNode;
  /** A comment on a card: the menu offers Report and nothing else. */
  reportOnly?: boolean;
  /** Over a profile banner: a dark disc like the Back button's, so it reads on any photo. */
  onPhoto?: boolean;
  /** Tests stand in for the server actions here. */
  actions?: Partial<typeof SAFETY_ACTIONS>;
}) {
  const { blockAccount, muteAccount, submitReport, unblockAccount, unmuteAccount } = { ...SAFETY_ACTIONS, ...actions };
  const { user, blockedIds, mutedIds, applySafetyChange, refresh } = useSocial();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"report" | "block" | "mute" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Unblock and Unmute run straight from the menu: a failure shows here, with Try again. */
  const [undoFailed, setUndoFailed] = useState<"unblock" | "unmute" | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const blocked = blockedIds.includes(reportedUserId);
  const muted = mutedIds.includes(reportedUserId);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!user || user.id === reportedUserId) return null;

  // The same wording as reportTitle in lib/safety/vouch-report.ts (a test keeps the two in step).
  const reportLabel =
    targetType === "user" ? "Report user" : targetType === "vouch" ? "Report vouch" : targetType === "post" ? "Report post" : targetType === "card_comment" ? "Report comment" : "Report reply";

  async function afterChange(type: "block" | "unblock" | "mute" | "unmute") {
    applySafetyChange({ type, userId: reportedUserId });
    // Block and mute already took their posts, replies and notices off in place.
    // Unblock and unmute need a read to bring them back.
    if (type === "unblock" || type === "unmute") await refresh();
  }

  async function onReport(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await submitReport({
      targetType,
      targetId,
      reportedUserId,
      reason,
      details,
    })
      .catch(() => ACTION_FAILED)
      .finally(() => setBusy(false));
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDialog(null);
    setReason("");
    setDetails("");
    setToast("Thanks, we'll review it");
  }

  async function onBlock() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setUndoFailed(null);
    const result = await (blocked ? unblockAccount(reportedUserId) : blockAccount(reportedUserId))
      .catch(() => ACTION_FAILED)
      .finally(() => setBusy(false));
    if (!result.ok) {
      if (blocked) setUndoFailed("unblock");
      else setError(result.error);
      return;
    }
    setDialog(null);
    await afterChange(blocked ? "unblock" : "block");
  }

  async function onMute() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setUndoFailed(null);
    const result = await (muted ? unmuteAccount(reportedUserId) : muteAccount(reportedUserId))
      .catch(() => ACTION_FAILED)
      .finally(() => setBusy(false));
    if (!result.ok) {
      if (muted) setUndoFailed("unmute");
      else setError(result.error);
      return;
    }
    setDialog(null);
    if (!muted) setToast(`You won't see posts from @${username}`);
    await afterChange(muted ? "unmute" : "mute");
  }

  return (
    <div ref={rootRef} className={onPhoto ? "relative shrink-0" : "relative -mt-1 shrink-0"}>
      <button
        type="button"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        className={
          onPhoto
            ? "tap grid h-11 w-11 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            : "hit-44 grid h-8 w-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/10"
        }
      >
        {onPhoto ? (
          <span className="grid h-9 w-9 place-items-center rounded-full bg-zinc-950/60 text-white">
            <Ellipsis className="h-5 w-5" />
          </span>
        ) : (
          <Ellipsis className="h-5 w-5" />
        )}
      </button>
      {open ? (
        <MenuSheet label={`Options for @${username}`} onClose={() => setOpen(false)}>
          {askPriceHref ? (
            <Link
              href={askPriceHref}
              role="menuitem"
              prefetch={false}
              data-ask-price=""
              className={menuSheetItem}
              onClick={() => setOpen(false)}
            >
              <MenuSheetIcon icon={Tag} />
              Ask price
            </Link>
          ) : null}
          {extraItem ? extraItem(() => setOpen(false)) : null}
          <button
            type="button"
            role="menuitem"
            className={menuSheetItem}
            onClick={() => {
              setOpen(false);
              setError(null);
              setDialog("report");
            }}
          >
            <MenuSheetIcon icon={Flag} />
            {reportLabel}
          </button>
          {reportOnly ? null : (
          <>
          <button
            type="button"
            role="menuitem"
            className={menuSheetItem}
            onClick={() => {
              setOpen(false);
              setError(null);
              if (muted) void onMute();
              else setDialog("mute");
            }}
          >
            <MenuSheetIcon icon={VolumeX} />
            {muted ? `Unmute @${username}` : `Mute @${username}`}
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${menuSheetItem} text-rose-600 dark:text-rose-400`}
            onClick={() => {
              setOpen(false);
              setError(null);
              if (blocked) void onBlock();
              else setDialog("block");
            }}
          >
            <MenuSheetIcon icon={Ban} />
            {blocked ? `Unblock @${username}` : `Block @${username}`}
          </button>
          </>
          )}
        </MenuSheet>
      ) : null}

      {dialog === "report" ? (
        <OnPage>
        <div
          // Over a sheet it was opened from (card comments sit at z-60).
          className="fixed inset-0 z-[70] grid place-items-center bg-black/50 px-4"
          // A tap in the dialog must not open the post row it sits in.
          onClick={(event) => event.stopPropagation()}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-title"
            onSubmit={(event) => void onReport(event)}
            className="w-full max-w-md rounded-2xl bg-white p-5 dark:bg-zinc-950"
          >
            <h2 id="report-title" className="text-lg font-semibold">
              {reportLabel}
            </h2>
            <fieldset className="mt-3 space-y-2">
              <legend className="text-sm font-medium">Reason</legend>
              {REPORT_REASON_CHOICES.map((item) => (
                <label key={item.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="reason"
                    value={item.id}
                    checked={reason === item.id}
                    onChange={() => setReason(item.id)}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>
            <label className="mt-4 block text-sm font-medium" htmlFor={`details-${targetId}`}>
              Details (optional)
            </label>
            <textarea
              id={`details-${targetId}`}
              value={details}
              maxLength={500}
              onChange={(event) => setDetails(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none dark:border-white/10"
            />
            <p className="mt-1 text-xs text-zinc-500">{details.length}/500</p>
            {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="hit-44 rounded-full border border-zinc-300 px-4 py-2 text-sm font-semibold dark:border-white/20"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !reason}
                className="hit-44 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
              >
                Submit
              </button>
            </div>
          </form>
        </div>
        </OnPage>
      ) : null}

      {dialog === "block" ? (
        <OnPage>
        <ConfirmDialog
          title={`Block @${username}?`}
          body="You won't see each other's posts, replies, or notifications. Follows between you are removed. You can unblock later, but follows won't come back."
          confirm="Block"
          busy={busy}
          error={error}
          onCancel={() => setDialog(null)}
          onConfirm={() => void onBlock()}
        />
        </OnPage>
      ) : null}

      {dialog === "mute" ? (
        <OnPage>
        <ConfirmDialog
          title={`Mute @${username}?`}
          body={`You won't see posts from @${username}. They won't know you muted them.`}
          confirm="Mute"
          busy={busy}
          error={error}
          onCancel={() => setDialog(null)}
          onConfirm={() => void onMute()}
        />
        </OnPage>
      ) : null}

      {undoFailed ? (
        <OnPage>
        <div
          role="alert"
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-full bg-zinc-900 py-0.5 pr-1 pl-4 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950"
        >
          <span className="min-w-0 truncate">
            {undoFailed === "unblock" ? `Couldn't unblock @${username}` : `Couldn't unmute @${username}`}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void (undoFailed === "unblock" ? onBlock() : onMute())}
            className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 font-semibold text-[#C4B5FD] disabled:opacity-60 dark:text-violet-700"
          >
            Try again
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setUndoFailed(null)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-950"
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        </OnPage>
      ) : null}

      {toast ? (
        <OnPage>
        <p
          role="status"
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-1/2 z-[70] -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950"
        >
          {toast}
        </p>
        </OnPage>
      ) : null}
    </div>
  );
}

/**
 * Draws a dialog or toast on the page itself, as MenuSheet does. Left where the
 * menu sits, a parent that blurs what is behind it (the DM thread's header)
 * pins a fixed child to itself: the dialog opens under the messages and the
 * toast lands behind the top bar.
 */
function OnPage({ children }: { children: ReactNode }) {
  return typeof document === "undefined" ? null : createPortal(children, document.body);
}

export function ConfirmDialog({
  title,
  body,
  confirm,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  confirm: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/50 px-4"
      // A tap in the dialog must not open the post row it sits in.
      onClick={(event) => event.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="safety-confirm-title"
        className="w-full max-w-md rounded-2xl bg-white p-5 dark:bg-zinc-950"
      >
        <h2 id="safety-confirm-title" className="text-lg font-semibold">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">{body}</p>
        {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="hit-44 rounded-full border border-zinc-300 px-4 py-2 text-sm font-semibold dark:border-white/20"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="hit-44 rounded-full bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function InteractionNote() {
  return <p className="text-sm text-zinc-500">You can&apos;t interact with this account.</p>;
}
