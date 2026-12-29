/**
 * Per warm server instance, bounded by one public metadata snapshot and one
 * in-flight request. Do not use for authenticated data, keys, prompts, quotes,
 * or jobs. Caller aborts never cancel other callers' shared metadata refresh.
 */
export function createPublicMetadataCache<T>(
  load: (signal: AbortSignal) => Promise<T>, ttlMs = 20_000,
  timeoutMs = 5_000, now = Date.now,
) {
  type Snapshot = { value: T; checkedAt: number };
  let cached: Snapshot | undefined;
  let inFlight: Promise<Snapshot> | undefined;
  function refresh() {
    if (!inFlight) {
      const pending = Promise.resolve().then(() => load(AbortSignal.timeout(timeoutMs)))
        .then(value => {
          const snapshot = { value, checkedAt: now() };
          cached = snapshot;
          return snapshot;
        });
      inFlight = pending;
      // Never keep a failed refresh in flight, or serve stale data after expiry.
      void pending.then(() => { inFlight = undefined; }, () => { inFlight = undefined; });
    }
    return inFlight;
  }
  return {
    async read(signal?: AbortSignal, fresh = false): Promise<Snapshot> {
      signal?.throwIfAborted();
      const pending = !fresh && cached && now() - cached.checkedAt < ttlMs
        ? Promise.resolve(cached) : refresh();
      let listener: (() => void) | undefined;
      try {
        const result = signal ? await Promise.race([pending, new Promise<never>((_, reject) => {
          listener = () => reject(signal.reason);
          signal.addEventListener('abort', listener, { once: true });
          if (signal.aborted) listener();
        })]) : await pending;
        return structuredClone(result);
      } finally {
        if (listener) signal?.removeEventListener('abort', listener);
      }
    },
  };
}
