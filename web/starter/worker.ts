import { startRefresh } from './start';

interface Env {
  /** A GitHub key that may only start workflows in this repository. */
  GITHUB_TOKEN?: string;
}

/**
 * Wakes at the time in `wrangler.jsonc` and starts the daily refresh. It has no `fetch`
 * handler and no address, so nobody can call it. The site does not need it: without it,
 * `.github/workflows/spare.yml` starts the refresh, only later.
 */
export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await startRefresh(env.GITHUB_TOKEN);
  },
};
