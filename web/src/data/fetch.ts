// Loading the static files under `data/`.

/** Caches the promise so concurrent callers share a request; failures are forgotten. */
export function cached<K, V>(
  cache: Map<K, Promise<V>>,
  key: K,
  load: () => Promise<V>,
): Promise<V> {
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = load().catch((error: unknown) => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, pending);
  return pending;
}

export async function fetchData(path: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}data/${path}`);
  } catch (cause) {
    throw new Error(`Could not load data/${path}: network error.`, { cause });
  }
  if (!response.ok) throw new Error(`Could not load data/${path}: HTTP ${response.status}.`);
  return response;
}

export async function fetchJson(path: string): Promise<unknown> {
  const response = await fetchData(path);
  try {
    return await response.json();
  } catch (cause) {
    // Typically an SPA fallback page served with a 200.
    throw new Error(`Could not load data/${path}: response is not JSON.`, { cause });
  }
}
