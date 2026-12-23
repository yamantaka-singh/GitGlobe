import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The clock is shared by the whole module, and each test has a clock of its own.
let download: typeof import('./download').download;
let downloadJson: typeof import('./download').downloadJson;
let HttpError: typeof import('./download').HttpError;

/** One answer of the fake host, which the test feeds by hand. */
interface Exchange {
  url: string;
  signal: AbortSignal;
  /** Whether the page gave up on the body. */
  cancelled: boolean;
  answer: (status?: number) => void;
  fail: (error: unknown) => void;
  send: (...bytes: number[]) => void;
  end: () => void;
  cut: () => void;
}

let host: Exchange[];

/** Lets everything that is already due run, without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const list = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)];
const sum = (numbers: readonly number[]) => numbers.reduce((total, n) => total + n, 0);

/** Records how a download ended, so that a rejection is never left unhandled. */
function follow<T>(promise: Promise<T>) {
  const outcome: { value?: T; error?: Error } = {};
  promise.then(
    (value) => (outcome.value = value),
    (error: Error) => (outcome.error = error),
  );
  return outcome;
}

/** Answers every request at once. */
function answerWith(reply: (url: string, nth: number) => Response) {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => reply(url, urls.push(url)));
  return urls;
}

const inPieces = (bytes: Uint8Array, size: number) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
        controller.close();
      },
    }),
  );

beforeEach(async () => {
  vi.resetModules();
  ({ download, downloadJson, HttpError } = await import('./download'));
  vi.useFakeTimers();
  host = [];
  // Like a browser, except that the body does not notice the signal by itself:
  // the code under test has to cancel its reader.
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    let answered!: (response: Response) => void;
    let failed!: (error: unknown) => void;
    const response = new Promise<Response>((resolve, reject) => {
      answered = resolve;
      failed = reject;
    });
    const exchange: Exchange = {
      url,
      signal,
      cancelled: false,
      answer: (status = 200) => answered(new Response(stream, { status })),
      fail: failed,
      send: (...bytes) => body.enqueue(Uint8Array.from(bytes)),
      end: () => body.close(),
      cut: () => body.error(new TypeError('network error')),
    };
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => void (body = controller),
      cancel: () => void (exchange.cancelled = true),
    });
    signal.addEventListener('abort', () => failed(signal.reason));
    host.push(exchange);
    return response;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('download', () => {
  it('returns the whole body, reports its bytes and leaves no timer', async () => {
    const seen: number[] = [];
    const got = follow(download('/a.bin', { onBytes: (n) => seen.push(n) }));
    host[0].answer();
    host[0].send(1, 2);
    host[0].send(3, 4, 5);
    host[0].end();
    await settle();

    expect(list(got.value!)).toEqual([1, 2, 3, 4, 5]);
    expect(seen).toEqual([2, 3]);
    expect(host.map((x) => x.url)).toEqual(['/a.bin']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns an empty body as no bytes', async () => {
    answerWith(() => new Response(null));
    expect(list(await download('/a.bin', { packed: true }))).toEqual([]);
  });
});

describe('a packed download', () => {
  const plain = Uint8Array.from([71, 71, 84, 49, 0, 0, 0, 9, 9, 9, 9, 9]);
  const packed = new Uint8Array(gzipSync(plain));

  it.each([1, 3, 1000])('asks for the .gz and unpacks it, in pieces of %i', async (size) => {
    const seen: number[] = [];
    const urls = answerWith(() => inPieces(packed, size));
    const got = await download('/a.bin', { packed: true, onBytes: (n) => seen.push(n) });

    expect(list(got)).toEqual([71, 71, 84, 49, 0, 0, 0, 9, 9, 9, 9, 9]);
    expect(urls).toEqual(['/a.bin.gz']);
    expect(sum(seen)).toBe(12);
  });

  it('is asked for by the name of the file, in front of its version', async () => {
    const urls = answerWith(() => inPieces(packed, 1000));
    await download('/a.bin?v=1', { packed: true });
    expect(urls).toEqual(['/a.bin.gz?v=1']);
  });

  it('uses the bytes as they are when the host has already unpacked them', async () => {
    const urls = answerWith(() => inPieces(plain, 1));
    expect(list(await download('/a.bin', { packed: true }))).toEqual([71, 71, 84, 49, 0, 0, 0, 9, 9, 9, 9, 9]);
    expect(urls).toEqual(['/a.bin.gz']);
  });

  it('does not take a lone first byte for a signature', async () => {
    answerWith(() => new Response(Uint8Array.from([0x1f])));
    expect(list(await download('/a.bin', { packed: true }))).toEqual([0x1f]);
  });

  it('asks for the plain file when the browser cannot unpack', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    const urls = answerWith(() => inPieces(plain, 5));
    expect((await download('/a.bin', { packed: true })).byteLength).toBe(12);
    expect(urls).toEqual(['/a.bin']);
  });

  it('moves to the plain file on a 404, which costs no attempt and no wait', async () => {
    const urls = answerWith((url, nth) => new Response('x', { status: url.endsWith('.gz') ? 404 : nth < 4 ? 503 : 200 }));
    const got = follow(download('/a.bin', { packed: true }));
    await settle();
    expect(urls).toEqual(['/a.bin.gz', '/a.bin']);
    await pass(10_000);
    expect(urls).toEqual(['/a.bin.gz', '/a.bin', '/a.bin', '/a.bin']);
    expect(list(got.value!)).toEqual([120]);
  });

  const lastByteChanged = packed.slice();
  lastByteChanged[lastByteChanged.length - 1] ^= 0xff;
  it.each([
    ['is garbage after its signature', Uint8Array.from([0x1f, 0x8b, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
    ['ends too early', packed.slice(0, -9)],
    ['does not match its own length', lastByteChanged],
  ])('moves to the plain file when the packed one %s', async (_, damaged) => {
    const seen: number[] = [];
    const urls = answerWith((url) => inPieces(url.endsWith('.gz') ? damaged : plain, 4));
    const got = await download('/a.bin', { packed: true, onBytes: (n) => seen.push(n) });

    expect(list(got)).toEqual([71, 71, 84, 49, 0, 0, 0, 9, 9, 9, 9, 9]);
    expect(urls).toEqual(['/a.bin.gz', '/a.bin']);
    expect(sum(seen)).toBe(12);
  });

  it('asks for the packed file again when only the connection was cut', async () => {
    follow(download('/a.bin', { packed: true }));
    host[0].answer();
    host[0].send(...packed.subarray(0, 12));
    await settle();
    host[0].cut();
    await pass(2_000);
    expect(host.map((x) => x.url)).toEqual(['/a.bin.gz', '/a.bin.gz']);
  });
});

describe('a download that fails', () => {
  it.each([408, 429, 500, 503])('asks again after a %i', async (status) => {
    const urls = answerWith((_, nth) => new Response('x', { status: nth === 1 ? status : 200 }));
    const got = follow(download('/a.bin'));
    await settle();
    expect(urls).toHaveLength(1); // not without a wait
    await pass(2_000);
    expect(urls).toHaveLength(2);
    expect(list(got.value!)).toEqual([120]);
  });

  it.each([400, 403, 404, 410])('takes a %i as the answer', async (status) => {
    const urls = answerWith(() => new Response('x', { status }));
    const got = follow(download('/tiles/a.bin'));
    await pass(60_000);
    expect(got.error).toBeInstanceOf(HttpError);
    expect(got.error).toMatchObject({ status });
    expect(urls).toHaveLength(1);
  });

  it('gives up after three network errors, and does not call that an abort', async () => {
    const got = follow(download('/tiles/a.bin'));
    for (let nth = 0; nth < 3; nth++) {
      host[nth].fail(new DOMException('The user agent stopped it', 'AbortError'));
      await pass(3_000);
    }
    expect(host).toHaveLength(3);
    expect(got.error?.name).toBe('Error');
    expect(got.error?.message).toBe('Could not load a.bin: the connection failed.');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('takes back the bytes of an attempt whose connection was cut', async () => {
    const seen: number[] = [];
    const got = follow(download('/a.bin', { onBytes: (n) => seen.push(n) }));
    host[0].answer();
    host[0].send(1, 2, 3);
    await settle();
    host[0].cut();
    await pass(2_000);
    host[1].answer();
    host[1].send(7, 8);
    host[1].end();
    await settle();
    expect(seen).toEqual([3, -3, 2]);
    expect(list(got.value!)).toEqual([7, 8]);
  });
});

describe('a download that stalls', () => {
  it('is dropped after 8 seconds without a first byte, and asked for again', async () => {
    const got = follow(download('/a.bin'));
    await pass(7_999);
    expect(host[0].signal.aborted).toBe(false);
    await pass(1);
    expect(host[0].signal.aborted).toBe(true);

    await pass(2_000);
    expect(host).toHaveLength(2);
    host[1].answer();
    host[1].send(5);
    host[1].end();
    await settle();
    expect(list(got.value!)).toEqual([5]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels its reader and takes back its bytes when it stops halfway', async () => {
    const seen: number[] = [];
    follow(download('/a.bin', { onBytes: (n) => seen.push(n) }));
    host[0].answer();
    await pass(5_000);
    host[0].send(1, 2, 3);
    await pass(7_999);
    expect(host[0].cancelled).toBe(false);
    await pass(1);
    expect(host[0].cancelled).toBe(true);
    expect(seen).toEqual([3, -3]);
  });

  it('cancels the reader behind the unpacking too', async () => {
    follow(download('/a.bin', { packed: true }));
    host[0].answer();
    host[0].send(...gzipSync('hello').subarray(0, 12));
    await pass(8_000);
    expect(host[0].cancelled).toBe(true);
  });

  it('fails after three attempts, under a name that is not AbortError', async () => {
    const got = follow(download('/tiles/a.bin'));
    await pass(60_000);
    expect(host).toHaveLength(3);
    expect(host.every((x) => x.signal.aborted)).toBe(true);
    expect(got.error?.name).toBe('StallError');
    expect(got.error?.message).toBe('Could not load a.bin: nothing arrived for 8 seconds.');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits its turn while bytes arrive for another file', async () => {
    const waiting = follow(download('/waiting.bin'));
    follow(download('/busy.bin'));
    host[1].answer();
    for (let i = 0; i < 6; i++) {
      await pass(5_000);
      host[1].send(i);
    }
    host[1].end();
    await pass(7_999);
    expect(host[0].signal.aborted).toBe(false);
    expect(waiting).toEqual({});
    await pass(1);
    expect(host[0].signal.aborted).toBe(true);
  });

  it('gives a file asked for late its own 8 seconds', async () => {
    follow(download('/early.bin'));
    await pass(7_000);
    follow(download('/late.bin'));
    await pass(1_000);
    expect(host.map((x) => x.signal.aborted)).toEqual([true, false]);
    await pass(6_999);
    expect(host[1].signal.aborted).toBe(false);
    await pass(1);
    expect(host[1].signal.aborted).toBe(true);
  });
});

describe('a download in a page that was frozen', () => {
  it('gets a new 8 seconds when the timer runs late, so that waiting data can land', async () => {
    const now = performance.now.bind(performance);
    let frozen = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now() + frozen);
    const got = follow(download('/a.bin'));
    await pass(5_000);
    frozen = 60_000; // the clock went on and the timer did not
    await pass(3_000);
    expect(host[0].signal.aborted).toBe(false);

    await pass(7_000);
    host[0].answer();
    host[0].send(6, 7);
    host[0].end();
    await settle();
    expect(list(got.value!)).toEqual([6, 7]);
    expect(host).toHaveLength(1);

    follow(download('/b.bin'));
    await pass(5_000);
    frozen = 120_000;
    await pass(3_000 + 7_999);
    expect(host[1].signal.aborted).toBe(false);
    await pass(1);
    expect(host[1].signal.aborted).toBe(true);
  });
});

describe('a download that the caller aborts', () => {
  const moments: Record<string, () => Promise<unknown> | void> = {
    'before the answer': () => {},
    'in the middle of the body': async () => {
      host[0].answer();
      host[0].send(1, 2, 3);
      await settle();
    },
    'in the wait before the next attempt': async () => {
      host[0].fail(new TypeError('Failed to fetch'));
      await settle();
    },
  };

  it.each(Object.keys(moments))('ends at once with an AbortError, %s', async (moment) => {
    const seen: number[] = [];
    const ac = new AbortController();
    const added = vi.spyOn(ac.signal, 'addEventListener');
    const removed = vi.spyOn(ac.signal, 'removeEventListener');
    const got = follow(download('/a.bin', { signal: ac.signal, onBytes: (n) => seen.push(n) }));
    await moments[moment]();

    ac.abort(new Error('any reason'));
    await settle();

    expect(got.error?.name).toBe('AbortError');
    expect(host[0].signal.aborted).toBe(true);
    expect(sum(seen)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(added).toHaveBeenCalled();
    expect(removed).toHaveBeenCalledTimes(added.mock.calls.length);
    await pass(60_000);
    expect(host).toHaveLength(1);
  });

  it('cancels the reader', async () => {
    const ac = new AbortController();
    follow(download('/a.bin', { signal: ac.signal }));
    await moments['in the middle of the body']();
    ac.abort();
    await settle();
    expect(host[0].cancelled).toBe(true);
  });

  it('asks for nothing when it was aborted beforehand', async () => {
    const ac = new AbortController();
    ac.abort();
    const got = follow(download('/a.bin', { signal: ac.signal }));
    await settle();
    expect(got.error?.name).toBe('AbortError');
    expect(host).toHaveLength(0);
  });

  it('does not disturb the same download started right after', async () => {
    const first = new AbortController();
    const dropped = follow(download('/a.bin', { signal: first.signal }));
    first.abort();
    const got = follow(download('/a.bin', { signal: new AbortController().signal }));
    host[1].answer();
    host[1].send(4, 2);
    host[1].end();
    await settle();
    expect(dropped.error?.name).toBe('AbortError');
    expect(list(got.value!)).toEqual([4, 2]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('downloadJson', () => {
  it('parses the body', async () => {
    answerWith(() => new Response('["é", 1]'));
    expect(await downloadJson('/a.json')).toEqual(['é', 1]);
  });

  it('says so when the answer is a web page, and takes back its bytes', async () => {
    const seen: number[] = [];
    const urls = answerWith(() => new Response('<!doctype html>'));
    const got = follow(downloadJson('/tiles/a.json', { onBytes: (n) => seen.push(n) }));
    await pass(60_000);
    expect(got.error?.message).toBe('Could not load a.json: the answer is not JSON.');
    expect(urls).toHaveLength(1);
    expect(seen).toEqual([15, -15]);
  });
});
