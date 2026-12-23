/**
 * Downloads one file, and asks again when nothing arrives.
 *
 * A connection can stay open and send nothing. The browser waits for minutes,
 * so this keeps its own clock. All downloads share it: a host may send files one
 * after another, and a file that waits for its turn is not a broken one.
 */

export interface DownloadOptions {
  signal?: AbortSignal;
  /** Unpacked bytes as they arrive; negative when an attempt is dropped. */
  onBytes?: (delta: number) => void;
  /** Try the packed copy first, the file's name with `.gz`. */
  packed?: boolean;
}

/** How long nothing may arrive, for any file, before a file is asked for again. */
const STALL_MS = 8000;
/**
 * A timer this late means that the page was frozen, not that the host was silent.
 * Browsers hold back the timers of a hidden tab by up to a second, which is normal.
 */
const LATE_MS = 2000;
const ATTEMPTS = 3;
/** The wait before the second attempt. The one before the third is twice as long. */
const RETRY_MS = 500;

const pathOf = (url: string) => url.split('?')[0]!;
const fileOf = (url: string) => pathOf(url).slice(pathOf(url).lastIndexOf('/') + 1);
const packedOf = (url: string) => `${pathOf(url)}.gz${url.slice(pathOf(url).length)}`;

export class HttpError extends Error {
  override readonly name = 'HttpError';
  constructor(url: string, readonly status: number) {
    super(`Could not load ${fileOf(url)}: HTTP ${status}.`);
  }
}

/** Not an AbortError: the callers take that name to mean that nobody is waiting. */
class StallError extends Error {
  override readonly name = 'StallError';
  constructor(url: string) {
    super(`Could not load ${fileOf(url)}: nothing arrived for ${STALL_MS / 1000} seconds.`);
  }
}

/** The packed file is damaged. Asking for it again would bring the same bytes. */
class UnpackError extends Error {
  override readonly name = 'UnpackError';
}

const abortError = () => new DOMException('The download was aborted.', 'AbortError');

/** When something last arrived, for any download. */
let lastArrival = 0;

/**
 * The body, unpacked when it is a gzip file. `signal` cancels the reader.
 * `explain` tells damaged contents from a connection that was cut.
 */
async function unpacked(body: ReadableStream<Uint8Array<ArrayBuffer>>, signal: AbortSignal) {
  const reader = body.getReader();
  signal.addEventListener('abort', () => void reader.cancel().catch(() => {}), { once: true });

  let cut = false;
  const read = async () => {
    try {
      const { value } = await reader.read();
      if (value) lastArrival = performance.now();
      return value;
    } catch (error) {
      cut = true;
      throw error;
    }
  };

  // A host may unpack a `.gz` by itself, so the first two bytes decide.
  const head: Uint8Array<ArrayBuffer>[] = [];
  const start: number[] = [];
  while (start.length < 2) {
    const chunk = await read();
    if (!chunk) break;
    head.push(chunk);
    start.push(...chunk.subarray(0, 2));
  }
  const raw = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const chunk = head.shift() ?? (await read());
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
  });
  const isGzip = start[0] === 0x1f && start[1] === 0x8b;
  return {
    stream: isGzip ? raw.pipeThrough(new DecompressionStream('gzip')) : raw,
    explain: (cause: unknown) => (isGzip && !cut ? new UnpackError('Could not unpack.', { cause }) : cause),
  };
}

function join(parts: readonly Uint8Array[]): ArrayBuffer {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole.buffer;
}

async function receive(url: string, signal: AbortSignal, count: (bytes: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (signal.aborted || !response.ok) {
    void response.body?.cancel().catch(() => {});
    throw signal.aborted ? abortError() : new HttpError(url, response.status);
  }
  lastArrival = performance.now();
  if (!response.body) return new ArrayBuffer(0);

  const { stream, explain } = await unpacked(response.body, signal);
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => {
      throw explain(error);
    });
    if (done) return join(parts);
    parts.push(value);
    count(value.length);
  }
}

/** One attempt. However it ends, it leaves no timer, listener, reader or count. */
async function attempt(url: string, { signal, onBytes }: DownloadOptions): Promise<ArrayBuffer> {
  const own = new AbortController();
  let since = performance.now();
  let due = Infinity;
  let counted = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let drop!: (reason: Error) => void;
  const dropped = new Promise<never>((_, reject) => {
    drop = reject;
  });

  const watch = () => {
    const now = performance.now();
    // Data may be waiting behind this timer, so it gets the time to land.
    if (now - due > LATE_MS) since = now;
    due = Math.max(since, lastArrival) + STALL_MS;
    if (due > now) timer = setTimeout(watch, due - now);
    else drop(new StallError(url));
  };
  const onAbort = () => drop(abortError());
  const count = (bytes: number) => {
    if (own.signal.aborted) return;
    counted += bytes;
    onBytes?.(bytes);
  };

  signal?.addEventListener('abort', onAbort);
  watch();
  try {
    return await Promise.race([receive(url, own.signal, count), dropped]);
  } catch (error) {
    if (counted > 0) onBytes?.(-counted);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    own.abort();
  }
}

/** Waits, or rejects as soon as the caller aborts. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort);
  });
}

/** The packed file is missing or damaged, so only the plain one can help. */
const isPackedUseless = (error: unknown) =>
  error instanceof UnpackError || (error instanceof HttpError && error.status === 404);

const isWorthRetrying = (error: unknown) =>
  !(error instanceof HttpError) || error.status === 408 || error.status === 429 || error.status >= 500;

export async function download(url: string, options: DownloadOptions = {}): Promise<ArrayBuffer> {
  const { signal, packed } = options;
  let source = packed && typeof DecompressionStream !== 'undefined' ? packedOf(url) : url;

  for (let tries = 1; ; ) {
    if (signal?.aborted) throw abortError();
    try {
      return await attempt(source, options);
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (source !== url && isPackedUseless(error)) {
        source = url;
        continue;
      }
      if (!isWorthRetrying(error) || tries === ATTEMPTS) {
        if (error instanceof HttpError || error instanceof StallError) throw error;
        throw new Error(`Could not load ${fileOf(url)}: the connection failed.`, { cause: error });
      }
    }
    await pause(RETRY_MS * tries, signal);
    tries++;
  }
}

export async function downloadJson<T>(url: string, options: DownloadOptions = {}): Promise<T> {
  const bytes = await download(url, options);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch (cause) {
    options.onBytes?.(-bytes.byteLength);
    throw new Error(`Could not load ${fileOf(url)}: the answer is not JSON.`, { cause });
  }
}
