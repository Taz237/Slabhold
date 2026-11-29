"use client";

import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { UserPlus } from "lucide-react";
import { useShareSheet, type ShareTarget } from "@/components/share-sheet";
import { SocialContext } from "@/components/social-provider";
import { fetchInviteCode as readInviteCode } from "@/lib/invites/code";
import { INVITE_SHARE_TEXT, invitePath } from "@/lib/share/links";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";

export function inviteTarget(username: string, code: string | null = null): ShareTarget {
  return {
    path: invitePath(username, code),
    title: "Invite a collector",
    text: INVITE_SHARE_TEXT,
    source: "invite",
  };
}

// One read per signed-in user per page load. A miss is forgotten so the next mount retries.
const codes = new Map<string, Promise<string | null>>();
// Bumped when a code is replaced, so every mounted entry point reads the new one.
const listeners = new Set<() => void>();
let version = 0;

/**
 * The cached read for this user. A failed load (supabase-js or the read) settles
 * to null and is forgotten, so the link works without a code and the next mount
 * retries. The read is swappable for tests only.
 */
export function loadInviteCode(userId: string, fetchInviteCode = readInviteCode): Promise<string | null> {
  let pending = codes.get(userId);
  if (!pending) {
    pending = loadSupabaseBrowser().then(fetchInviteCode)
      .then((code) => {
        if (!code) codes.delete(userId);
        return code;
      })
      .catch(() => {
        codes.delete(userId);
        return null;
      });
    codes.set(userId, pending);
  }
  return pending;
}

/** After a reset: every invite entry point on the page shares the new code. */
export function replaceInviteCode(userId: string, code: string) {
  codes.set(userId, Promise.resolve(code));
  version += 1;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Your invite code, read as soon as an invite entry point mounts so the link is
 * ready by the time you tap. Null in local mode, before the migration, or
 * while it loads; the link then has no code and gets no follow-back.
 */
export function useInviteCode(): { code: string | null; loading: boolean } {
  // Read without throwing: a card's Share button can draw outside the app's providers, with no code.
  const social = useContext(SocialContext);
  const userId = social?.mode === "supabase" ? (social.user?.id ?? null) : null;
  const current = useSyncExternalStore(subscribe, () => version, () => 0);
  const [loaded, setLoaded] = useState<{ userId: string; version: number; code: string | null } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void loadInviteCode(userId).then((code) => {
      if (!cancelled) setLoaded({ userId, version: current, code });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, current]);

  const ready = loaded && loaded.userId === userId ? loaded : null;
  return {
    // A replaced code shows at once; the old one is never shared after a reset.
    code: ready && ready.version === current ? ready.code : null,
    loading: Boolean(userId) && !(ready && ready.version === current),
  };
}

/**
 * Your invite link (/i/<username>?c=<code>) through the native share sheet on
 * a phone. On a computer, or when sharing fails, our sheet: Post on X and Copy link.
 */
export function useInviteShare(username: string) {
  const { code } = useInviteCode();
  return useShareSheet(inviteTarget(username, code));
}

/** On your own profile, next to Edit profile. */
export function InviteButton({ username, className }: { username: string; className: string }) {
  const { share, sheet } = useInviteShare(username);
  return (
    <>
      <button type="button" data-invite-button="" onClick={() => void share()} className={className}>
        <UserPlus aria-hidden className="mr-1.5 h-4 w-4 shrink-0" />
        Invite a collector
      </button>
      {sheet}
    </>
  );
}
