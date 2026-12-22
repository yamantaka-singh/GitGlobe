import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadRepo } from './repos';

const gone = (name: string) => ({ name, missing: true as const });

const stub = (respond: () => Response) => {
  const fetch = vi.fn(async (_url: string) => respond());
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

// Each case uses its own file number: the cache lives as long as the module.
describe('loadRepo', () => {
  it('reads the row from its file of 100, fetching once', async () => {
    const fetch = stub(() => Response.json([gone('a/zero'), gone('a/one')]));
    expect(await loadRepo(201, 'a/one')).toEqual(gone('a/one'));
    expect(await loadRepo(200, 'a/zero')).toEqual(gone('a/zero'));
    expect(fetch.mock.calls).toEqual([['/data/repo/2.json']]);
  });

  it('throws when the row belongs to another repository', async () => {
    stub(() => Response.json([gone('a/other')]));
    await expect(loadRepo(300, 'a/wanted')).rejects.toThrow(/does not match a\/wanted/);
    await expect(loadRepo(301, 'a/wanted')).rejects.toThrow(/does not match/);
  });

  it.each([
    [400, () => new Response('', { status: 500 }), /HTTP 500/],
    [500, () => new Response('<html>'), /not JSON/],
    [600, () => Response.json({}), /not a list/],
  ])('rejects file for ordinal %i and retries', async (ordinal, bad, message) => {
    stub(bad);
    await expect(loadRepo(ordinal, 'a/b')).rejects.toThrow(message);
    stub(() => Response.json([gone('a/b')]));
    expect(await loadRepo(ordinal, 'a/b')).toEqual(gone('a/b'));
  });

  it.each([-1, 1.5, NaN])('rejects ordinal %d', async (ordinal) => {
    await expect(loadRepo(ordinal, 'a/b')).rejects.toThrow(/Invalid/);
  });
});
