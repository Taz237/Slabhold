/**
 * The two list screens that read their own rows before the site snapshot
 * (lib/social/inbox-first.ts). A message thread and a profile have their own
 * first read (lib/social/screen-first.ts). Kept apart from the read itself, so the provider
 * can ask this on the first load and fetch the rest only on these screens.
 */
export function isInboxFirstPath(pathname: string): boolean {
  return /^\/(notifications|messages)\/*$/.test(pathname);
}

/**
 * How long the full load waits for the inbox-first read. Past this (a bad
 * signal, a request that never answers) the full load starts anyway and the
 * read is dropped, so the screen behaves as it does on any other first load.
 */
export const INBOX_FIRST_CAP_MS = 3000;

/** `work`, or null once `ms` pass. A value that lands after that is dropped. */
export function capped<T>(
  work: Promise<T>,
  ms: number,
  schedule: (fn: () => void, ms: number) => unknown = setTimeout,
  cancel: (timer: never) => void = clearTimeout,
): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = schedule(() => resolve(null), ms);
    const stop = () => cancel(timer as never);
    work.then(
      (value) => (stop(), resolve(value)),
      (error) => (stop(), reject(error)),
    );
  });
}
