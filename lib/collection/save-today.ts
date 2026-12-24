import { afterFirstIdle } from "@/lib/ui/idle";

/**
 * Collection opened from inside the app: ask the server to save today's
 * total, once the screen is drawn. Fire and forget: the nightly job saves it
 * too. Returns a cancel for a screen closed before then.
 */
export function saveTodayWhenIdle(send: typeof fetch = fetch): () => void {
  return afterFirstIdle(() => {
    void send("/api/collection/snapshot", { method: "POST", keepalive: true }).catch(() => {});
  });
}
