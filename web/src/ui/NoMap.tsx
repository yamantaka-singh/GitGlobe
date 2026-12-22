import type { Trouble } from '../globe/trouble';

const TOPICS = 'You can still browse the projects by topic.';

const WORDS: Record<Trouble['cause'] | 'unloaded', { what: string; advice: string }> = {
  missing: {
    what: `The map needs WebGL 2, and this browser or its graphics chip does not offer it. ${TOPICS}`,
    advice:
      "To see the map on a phone, update Chrome and Android System WebView, or try Firefox. On a computer, switch on hardware acceleration in the browser's settings.",
  },
  stopped: {
    what: 'The graphics of this device stopped while the map was loading, and the browser now holds the map back for some minutes.',
    advice: 'Wait three minutes, then try again. The map then starts with less detail.',
  },
  unloaded: {
    what: `The map could not load. ${TOPICS}`,
    advice: 'Check your connection, then try again.',
  },
};

/** Stands in for the map where there is none. A crawler without a GPU reads this, so it says what the site is. */
export function NoMap({ cause, reason = '' }: { cause: keyof typeof WORDS; reason?: string }) {
  const { what, advice } = WORDS[cause];
  return (
    <div className="app">
      {/* It scrolls on a short screen. */}
      <div className="app__fallback" role="alert" style={{ maxHeight: '100%', overflowY: 'auto' }}>
        <h1>Find open-source projects near the ones you know</h1>
        <p>200,000 GitHub projects on one planet. Projects that do the same work share the same ground.</p>
        <p>{what}</p>
        <p className="muted">{advice}</p>
        {reason && <p className="note">The browser says: {reason}</p>}
        <button className="btn btn--primary" style={{ marginTop: 16 }} onClick={() => location.reload()}>
          Try again
        </button>
        <p>
          {/* 44px high for a finger. */}
          <a href="/topics/" style={{ display: 'inline-block', padding: '10px 0', marginRight: 24 }}>
            All topics
          </a>
          <a href="/about/" style={{ display: 'inline-block', padding: '10px 0' }}>
            About GitGlobe
          </a>
        </p>
      </div>
    </div>
  );
}
