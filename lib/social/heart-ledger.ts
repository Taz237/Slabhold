/**
 * What the server last said about each heart that still has taps on the way.
 *
 * A heart flips on the tap and saves in the background, one save at a time.
 * Tap twice fast and two saves wait in line. When the last one fails, the
 * heart must go back to what is really saved, not to what the screen showed
 * between the two taps: with no signal, like then unlike used to leave a
 * heart on that was never saved.
 */
export function createHeartLedger<Saved>() {
  const open = new Map<string, { saved: Saved; waiting: number }>();
  return {
    /** A tap is on its way. `now` is what is saved, kept only for the first tap in line. */
    tap(id: string, now: Saved): void {
      const entry = open.get(id);
      if (entry) entry.waiting += 1;
      else open.set(id, { saved: now, waiting: 1 });
    },
    /**
     * One save answered. `change` is what it saved, or null when it failed.
     * Returns what is saved once no tap is waiting. Null while a later tap is
     * still on its way: that one decides what shows.
     */
    answer(id: string, change: ((saved: Saved) => Saved) | null): Saved | null {
      const entry = open.get(id);
      if (!entry) return null;
      if (change) entry.saved = change(entry.saved);
      entry.waiting -= 1;
      if (entry.waiting > 0) return null;
      open.delete(id);
      return entry.saved;
    },
    /** A tap on this heart is still on its way. */
    waiting(id: string): boolean {
      return open.has(id);
    },
  };
}
