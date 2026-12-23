import { describe, expect, it, vi } from 'vitest';

import { startRefresh } from './start';
import worker from './worker';

const TOKEN = 'test-token';

/** GitHub, giving these answers in turn. An error stands for a broken connection. */
function github(...answers: (number | Error)[]) {
  const left = [...answers];
  return vi.fn(async (_url: string, _init: RequestInit): Promise<Response> => {
    const answer = left.shift();
    if (answer === undefined) throw new Error('Asked more often than the test expects.');
    if (answer instanceof Error) throw answer;
    return new Response(answer === 204 ? null : '{"message":"Said by GitHub"}', { status: answer });
  });
}

const noWait = async (): Promise<void> => {};

describe('startRefresh', () => {
  it('asks GitHub once to run the site workflow on main', async () => {
    const fetch = github(204);

    await startRefresh(TOKEN, { fetch, wait: noWait });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(
      'https://api.github.com/repos/yamantaka-singh/GitGlobe/actions/workflows/site.yml/dispatches',
    );
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ ref: 'main' });
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    // GitHub refuses a request without one.
    expect(headers.get('user-agent')).toBeTruthy();
  });

  it('takes the newer answer with a body as a success too', async () => {
    const fetch = github(200);

    await startRefresh(TOKEN, { fetch, wait: noWait });

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again after a fault at GitHub, a full queue or a broken connection', async () => {
    for (const fault of [502, 429, new Error('connection lost')]) {
      const fetch = github(fault, 204);
      const wait = vi.fn(noWait);

      await startRefresh(TOKEN, { fetch, wait });

      expect(fetch).toHaveBeenCalledTimes(2);
      expect(wait).toHaveBeenCalledTimes(1);
    }
  });

  it('gives up after three tries and says why', async () => {
    const fetch = github(500, new Error('connection lost'), 503);

    await expect(startRefresh(TOKEN, { fetch, wait: noWait })).rejects.toThrow(/503/);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not ask again when GitHub refuses the key or the request', async () => {
    for (const refusal of [401, 403, 404, 422]) {
      const fetch = github(refusal);

      await expect(startRefresh(TOKEN, { fetch, wait: noWait })).rejects.toThrow(
        new RegExp(`${refusal}.*Said by GitHub`),
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('says so when the key is missing, and asks nothing', async () => {
    const fetch = github();

    for (const missing of [undefined, '', '  ']) {
      await expect(startRefresh(missing, { fetch, wait: noWait })).rejects.toThrow(/GITHUB_TOKEN/);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never puts the key into an error', async () => {
    const lost = new Error('connection lost');
    for (const answers of [[401], [500, 500, 500], [lost, lost, lost]]) {
      const fetch = github(...answers);

      const error = await startRefresh(TOKEN, { fetch, wait: noWait }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toContain(TOKEN);
    }
  });
});

describe('the Worker', () => {
  it('answers no web requests', () => {
    expect(Object.keys(worker)).toEqual(['scheduled']);
  });

  it('fails the run when the start fails, so that Cloudflare shows it', async () => {
    await expect(worker.scheduled({}, {})).rejects.toThrow(/GITHUB_TOKEN/);
  });
});
