import { useEffect, useState } from 'react';

import { globeCamera } from '../camera/Rig';
import { Menu as MenuIcon } from 'lucide-react';

import { useGlobeStore } from '../store/useGlobeStore';
import { goToRegion } from '../camera/goTo';
import { sceneIndex } from '../globe/Scene';
import { DOMAIN_PALETTE } from '../globe/palette';
import { SpeedTest } from '../bench/SpeedTest';
import { followAddress } from '../share/followAddress';
import { nameLayer } from '../globe/useMapNames';
import { Reticle } from './Reticle';
import { RepoDetailPanel } from './RepoDetailPanel';
import { SearchBox } from './SearchBox';
import { Stats } from './Stats';
import { Tutorial } from './Tutorial';

const MENU_ID = 'menu';
const closeMenu = () => document.getElementById(MENU_ID)?.hidePopover();

function showRegion(index: number) {
  closeMenu();
  goToRegion(index);
}

/**
 * The globe has the screen. Over it sit a search field and one menu button, and
 * everything else is a step behind those two.
 */
export function Hud() {
  const entered = useGlobeStore((s) => s.entered);
  const showTelemetry = useGlobeStore((s) => s.showTelemetry);
  const { manifest } = sceneIndex;

  useEffect(followAddress, []);
  useFirstScreen();

  return (
    // `main` rather than `div`: with the canvas hidden from assistive tech, this
    // subtree is the only content a screen reader has, so it needs to be the
    // page's main landmark rather than an anonymous container.
    <main className="hud">
      {entered && (
        <>
          <MapNames />
          <Reticle />
          <header className="topbar">
            <button className="wordmark" onClick={() => showRegion(-1)}>
              GitGlobe
            </button>
            <SearchBox />
            <button className="btn btn--float" popoverTarget={MENU_ID} aria-label="Menu">
              <MenuIcon size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </header>
          <Menu />
          {showTelemetry && (
            <Stats
              projects={manifest?.total ?? 0}
              links={manifest?.graph?.directedEdges ?? 0}
              regions={manifest?.domains.length ?? 0}
            >
              {import.meta.env.DEV && <SpeedTest />}
            </Stats>
          )}
          <RepoDetailPanel />
          <Tutorial />
          <Hint />
        </>
      )}
    </main>
  );
}

/** What the map does while the first screen lies over it: `FirstScreen.tsx`. */
function useFirstScreen() {
  const entered = useGlobeStore((s) => s.entered);
  // Not before the picture is gone, or a still planet would lie over the one that moves.
  const opens = useGlobeStore((s) => s.wantsMap && s.settled);

  // Hold the globe far out until the user commits.
  useEffect(() => {
    if (entered) return;
    useGlobeStore.getState().setAutoRotate(true);
    void globeCamera.establish();
  }, [entered]);

  useEffect(() => {
    const { entered: isIn, reducedMotion, setEntered } = useGlobeStore.getState();
    if (!opens || isIn) return;
    setEntered(true);
    globeCamera.open(reducedMotion);
  }, [opens]);
}

/** Holds the names on the ground. `globe/useMapNames.ts` writes them. */
function MapNames() {
  return (
    <div
      className="map-names"
      aria-hidden="true"
      ref={(el) => {
        nameLayer.el = el;
      }}
    />
  );
}

function Menu() {
  const activeDomain = useGlobeStore((s) => s.activeDomain);
  const showTelemetry = useGlobeStore((s) => s.showTelemetry);
  const domains = sceneIndex.manifest?.domains ?? [];

  return (
    <div id={MENU_ID} popover="auto" className="menu card" role="dialog" aria-label="Menu">
      <h2>Regions</h2>
      <nav className="regions" aria-label="Regions">
        <button aria-pressed={activeDomain === -1} onClick={() => showRegion(-1)}>
          <span className="swatch swatch--all" />
          All regions
        </button>
        {domains.map((d, i) => (
          <button key={d} aria-pressed={activeDomain === i} onClick={() => showRegion(i)}>
            <span className="swatch" style={{ background: DOMAIN_PALETTE[i] }} />
            {d}
          </button>
        ))}
      </nav>
      <div className="menu__more">
        <button
          className="btn"
          onClick={() => {
            closeMenu();
            useGlobeStore.getState().setTutorialOpen(true);
          }}
        >
          Help
        </button>
        <button
          className="btn"
          aria-pressed={showTelemetry}
          onClick={() => {
            closeMenu();
            useGlobeStore.getState().setSelected(-1);
            useGlobeStore.getState().setShowTelemetry(!showTelemetry);
          }}
        >
          Stats
        </button>
        <a className="btn" href="/topics/">
          All topics
        </a>
        <a className="btn" href="/about/">
          About
        </a>
      </div>
    </div>
  );
}

/** One line on how to move, gone for good at the first touch of the globe. */
function Hint() {
  const [done, setDone] = useState(false);
  const covered = useGlobeStore((s) => s.selectedId !== -1 || s.tutorialOpen || s.showTelemetry);

  useEffect(() => {
    if (done) return;
    const onUse = (e: Event) => {
      if (e.target instanceof HTMLCanvasElement) setDone(true);
    };
    window.addEventListener('pointerdown', onUse);
    window.addEventListener('wheel', onUse, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onUse);
      window.removeEventListener('wheel', onUse);
    };
  }, [done]);

  if (done || covered) return null;
  // Two hints, one per input model, switched in CSS on `(hover: none)`.
  return (
    <p className="hint">
      <span className="hint__pointer">Drag to turn, scroll to zoom</span>
      <span className="hint__touch">Drag to turn, pinch to zoom</span>
    </p>
  );
}
