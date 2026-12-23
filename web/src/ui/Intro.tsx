import { useEffect } from 'react';
import { useGlobeStore } from '../store/useGlobeStore';
import { globeCamera } from '../camera/Rig';
import { PEOPLE } from '../people';

/**
 * The first screen: what this is, one button, and who made it. It arrives after the
 * letters of `loading/LoadingScreen.tsx`, or says that the load failed.
 * It is mounted from the start, because it also sets the camera.
 */
export function Intro() {
  const entered = useGlobeStore((s) => s.entered);
  const revealed = useGlobeStore((s) => s.revealed);
  const loadError = useGlobeStore((s) => s.loadError);
  const isQuick = useGlobeStore((s) => s.isQuick);

  // Hold the globe far out until the user commits.
  useEffect(() => {
    if (entered) return;
    useGlobeStore.getState().setAutoRotate(true);
    void globeCamera.establish();
  }, [entered]);

  const start = () => {
    const store = useGlobeStore.getState();
    store.setEntered(true);
    globeCamera.open(store.reducedMotion);
  };

  if (!revealed && !loadError) return null;

  return (
    <div className={loadError || isQuick ? 'intro intro--now' : 'intro'}>
      <span className="wordmark">GitGlobe</span>

      <div className="intro__pitch">
        <h1>Find open-source projects near the ones you know</h1>
        <p>200,000 GitHub projects on one planet. Projects that do the same work share the same ground.</p>
      </div>

      <div className="intro__go">
        {loadError ? (
          <>
            <p className="alert" role="alert" title={loadError}>
              The map could not load. Check your connection, then try again.
            </p>
            <button className="btn btn--primary" onClick={() => useGlobeStore.getState().retryLoad()}>
              Try again
            </button>
          </>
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
