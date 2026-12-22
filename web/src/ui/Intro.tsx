import { useEffect } from 'react';
import { isReady, useGlobeStore } from '../store/useGlobeStore';
import { globeCamera } from '../camera/Rig';

const PEOPLE = [
  {
    name: 'Yashasvi Dabas',
    photo: '/maki-144.jpg',
    github: 'https://github.com/ydabas-hue',
    linkedin: 'https://www.linkedin.com/in/yashasvi-the-boss',
  },
  {
    name: 'Mrityunjay Singh',
    photo: '/toji-144.jpg',
    github: 'https://github.com/yamantaka-singh',
    linkedin: 'https://www.linkedin.com/in/yamantakasingh',
  },
];

/**
 * Two screens before the map: a loading screen, then what this is, one button,
 * and who made it. `globe/motion.ts` moves the globe from one to the next.
 */
export function Intro() {
  const entered = useGlobeStore((s) => s.entered);
  const ready = useGlobeStore(isReady);
  const loadError = useGlobeStore((s) => s.loadError);

  // Hold the globe far out until the user commits, so opening the map has
  // somewhere to travel from. It turns slowly here and nowhere else.
  useEffect(() => {
    if (entered) return;
    useGlobeStore.getState().setAutoRotate(true);
    void globeCamera.establish();
  }, [entered]);

  const start = () => {
    const store = useGlobeStore.getState();
    store.setAutoRotate(false);
    store.setEntered(true);
    void globeCamera.reset(store.reducedMotion);
  };

  if (!ready && !loadError) return <Loading />;

  return (
    <div className="intro">
      <span className="wordmark">GitGlobe</span>

      <div className="intro__pitch">
        <h1>Find open-source projects near the ones you know</h1>
        <p>200,000 GitHub projects on one planet. Projects that do the same work share the same ground.</p>
      </div>

      <div className="intro__go">
        {loadError ? (
          <p className="alert" role="alert" title={loadError}>
            The map could not load. Reload the page to try again.
          </p>
        ) : (
          <button className="btn btn--primary" onClick={start}>
            Open the map
          </button>
        )}
      </div>

      <ul className="intro__team" aria-label="Made by">
        {PEOPLE.map((p) => (
          <li key={p.name}>
            <img src={p.photo} alt="" width={36} height={36} />
            <div>
              <span className="intro__name">{p.name}</span>
              <a href={p.github} target="_blank" rel="noreferrer" aria-label={`${p.name} on GitHub`}>
                GitHub
              </a>
              <a href={p.linkedin} target="_blank" rel="noreferrer" aria-label={`${p.name} on LinkedIn`}>
                LinkedIn
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A ring round the bare planet that fills as the map's files arrive. */
function Loading() {
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  return (
    <div className="loading">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="48" pathLength={100} />
        <circle cx="50" cy="50" r="48" pathLength={100} strokeDasharray={`${percent} 100`} />
      </svg>
      <p role="progressbar" aria-label="Loading the map" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <strong>{percent}%</strong>
        Loading the map
      </p>
    </div>
  );
}
