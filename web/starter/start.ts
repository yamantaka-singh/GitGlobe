/**
 * Asks GitHub to run the Site workflow on main, which refreshes the data and deploys
 * the site. GitHub answers at once; the work itself runs there and takes about half an
 * hour.
 */

const RUN_SITE_WORKFLOW =
  'https://api.github.com/repos/yamantaka-singh/GitGlobe/actions/workflows/site.yml/dispatches';

const TRIES = 3;
const WAIT_BETWEEN_TRIES_MS = 20_000;
const ANSWER_WITHIN_MS = 20_000;
/** Enough of GitHub's answer to see what is wrong. */
const REASON_LENGTH = 300;

const TOO_MANY_REQUESTS = 429;
const SERVER_FAULT = 500;

export interface Outside {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  wait: (ms: number) => Promise<void>;
}

const outside: Outside = {
  fetch: (url, init) => fetch(url, init),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

interface Attempt {
  started: boolean;
  /** Whether the same request may succeed a little later. */
  again: boolean;
  problem: string;
}

async function attempt(token: string, send: Outside['fetch']): Promise<Attempt> {
  try {
    const answer = await send(RUN_SITE_WORKFLOW, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        // GitHub refuses a request without one.
        'User-Agent': 'refresh-starter',
      },
      body: JSON.stringify({ ref: 'main' }),
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    if (answer.ok) return { started: true, again: false, problem: '' };
    const reason = (await answer.text()).slice(0, REASON_LENGTH);
    return {
      started: false,
      again: answer.status === TOO_MANY_REQUESTS || answer.status >= SERVER_FAULT,
      problem: `GitHub answered ${answer.status}: ${reason}`,
    };
  } catch (error) {
    // The request may have arrived all the same. A second start then only repeats the
    // refresh, because the workflow runs one at a time.
    return { started: false, again: true, problem: `No answer from GitHub: ${String(error)}` };
  }
}

/** Resolves once GitHub has accepted the start, and rejects with the reason if it does not. */
export async function startRefresh(
  token: string | undefined,
  { fetch: send, wait }: Outside = outside,
): Promise<void> {
  if (!token?.trim()) throw new Error('The secret GITHUB_TOKEN is not set.');
  for (let tried = 1; ; tried++) {
    const { started, again, problem } = await attempt(token.trim(), send);
    if (started) return;
    if (!again || tried === TRIES) {
      throw new Error(`The refresh was not started, tries: ${tried}. ${problem}`);
    }
    await wait(WAIT_BETWEEN_TRIES_MS);
  }
}
