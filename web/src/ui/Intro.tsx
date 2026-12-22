import { useEffect } from 'react';
import { useGlobeStore } from '../store/useGlobeStore';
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
 * The first screen: what this is, one button, and who made it.
 *
 * It also buys real time: tiles and the 4 MB graph finish loading behind it
 * instead of popping in under the cursor. `.app--intro` in the stylesheet moves
 * the globe aside and fades this screen out, so it stays mounted.
 */
export function Intro() {
  const entered = useGlobeStore((s) => s.entered);
  const ready = useGlobeStore((s) => s.totalPoints > 0 && s.graphReady);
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

  return (
    <div className="intro">
      <div className="intro__inner">
        <h1 className="intro__headline">Find open-source projects near the ones you know</h1>
        <p className="intro__body">
          About 200,000 GitHub repositories, placed by what they do. Similar projects sit side by
          side, and lines show which ones depend on each other.
        </p>

        {loadError ? (
          <p className="alert" role="alert" title={loadError}>
            The map could not load. Reload the page to try again.
          </p>
        ) : (
          <button className="btn btn--primary intro__start" onClick={start} disabled={!ready}>
            {ready ? 'Open the map' : 'Loading the map…'}
          </button>
        )}

        <ul className="intro__team" aria-label="Made by">
          {PEOPLE.map((p) => (
            <li key={p.name}>
              <img src={p.photo} alt="" width={48} height={48} />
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
    </div>
  );
}
