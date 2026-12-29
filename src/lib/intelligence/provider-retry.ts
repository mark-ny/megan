// Retry only an explicit failed HTTP 503, before accepting any generation
// response. Never retry a rejected fetch/timeout or an accepted stream here.
const MAX_RETRIES = 2;
const MAX_DELAY_MS = 5000;
const BASE_DELAY_MS = 500;

export function retryDelay(response: Response, attempt: number, now = Date.now(), random = Math.random()): number | undefined {
  if (response.status !== 503 || attempt >= MAX_RETRIES ||
      response.headers.get('X-Should-Retry')?.toLowerCase() === 'false') return;
  let minimum = 0;
  const header = response.headers.get('Retry-After')?.trim();
  if (header) {
    const seconds = /^\d+(?:\.\d+)?$/.test(header) ? Number(header) * 1000 : NaN;
    minimum = Number.isFinite(seconds) ? seconds : Date.parse(header) - now;
    if (!Number.isFinite(minimum)) return;
  }
  if (minimum > MAX_DELAY_MS) return; // Never shorten the provider's wait.
  return Math.ceil(Math.min(MAX_DELAY_MS, Math.max(minimum, BASE_DELAY_MS * 2 ** attempt) + 250 * random));
}

export const waitForRetry = (delay: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const onAbort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, delay);
    signal.addEventListener('abort', onAbort, {once:true});
  });

export async function fetchWithTransientRetry(
  transport: typeof fetch, url: string, init: RequestInit & {signal: AbortSignal},
  wait = waitForRetry
): Promise<Response> {
  for (let attempt = 0;; attempt++) {
    init.signal.throwIfAborted();
    const response = await transport(url, init);
    const delay = retryDelay(response, attempt);
    if (delay === undefined) return response;
    // Cancel the failed body before waiting without ever reading/logging its contents.
    // Do not await a potentially stalled upstream cancellation.
    void response.body?.cancel().catch(() => {});
    await wait(delay, init.signal);
  }
}
