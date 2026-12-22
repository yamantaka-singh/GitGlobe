import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';

import { Menu as MenuIcon } from 'lucide-react';

import { useGlobeStore } from '../store/useGlobeStore';
import { globeCamera } from '../camera/Rig';
import { sceneIndex } from '../globe/Scene';
import { DOMAIN_PALETTE } from '../globe/palette';
import { regionLabels } from '../globe/useRegionLabels';
import { CloseButton } from './CloseButton';
import { Reticle } from './Reticle';
import { Intro } from './Intro';
import { RepoDetailPanel } from './RepoDetailPanel';
import { SearchBox } from './SearchBox';
import { Tutorial } from './Tutorial';
import { group } from './num';

function useFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const tick = () => {
      frames++;
      const now = performance.now();
      if (now - last >= 500) {
        setFps((frames / (now - last)) * 1000);
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

const MENU_ID = 'menu';
const closeMenu = () => document.getElementById(MENU_ID)?.hidePopover();

const resetView = () => void globeCamera.reset(useGlobeStore.getState().reducedMotion);

function showRegion(index: number) {
  const store = useGlobeStore.getState();
  closeMenu();
  store.setSelected(-1);
  if (index < 0 || index === store.activeDomain) {
    store.setActiveDomain(-1);
    resetView();
    return;
  }
  store.setActiveDomain(index);
  const dirs = (sceneIndex.manifest?.clusters ?? [])
    .filter((c) => c.domain === index)
    .map((c) => {
      const st = Math.sin(c.theta);
      return new THREE.Vector3(st * Math.cos(c.phi), Math.cos(c.theta), st * Math.sin(c.phi));
    });
  if (dirs.length > 0) void globeCamera.flyToDirections(dirs, { padding: 0.35 });
}

/**
 * The globe has the screen. Over it sit a search field and one menu button, and
 * everything else is a step behind those two.
 */
export function Hud() {
  const entered = useGlobeStore((s) => s.entered);
  const showTelemetry = useGlobeStore((s) => s.showTelemetry);

  return (
    // `main` rather than `div`: with the canvas hidden from assistive tech, this
    // subtree is the only content a screen reader has, so it needs to be the
    // page's main landmark rather than an anonymous container.
    <main className="hud">
      <Intro />
      {entered && (
        <>
          <RegionNames />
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
          {showTelemetry && <Telemetry />}
          <RepoDetailPanel />
          <Tutorial />
          <Hint />
        </>
      )}
    </main>
  );
}

/** Region names on the globe. The menu has the same list for the keyboard and
    screen readers, so these stay out of their way. */
function RegionNames() {
  const domains = sceneIndex.manifest?.domains ?? [];
  return (
    <div className="region-names" aria-hidden="true">
      {domains.map((d, i) => (
        <button
          key={d}
          tabIndex={-1}
          ref={(el) => {
            regionLabels[i] = el;
          }}
          onClick={() => showRegion(i)}
        >
          {d.replace(' (mixed)', '')}
        </button>
      ))}
    </div>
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

const SHOW_BENCHMARK = true;


function Telemetry() {
  const fps = useFps();
  const {
    totalPoints,
    loadedBands,
    graphReady,
    ambientArcCount,
    focusArcCount,
    tier,
    sizeScale,
    autoRotate,
    showAmbientArcs,
    benchRunning,
    benchResults,
  } = useGlobeStore(
    useShallow((s) => ({
      totalPoints: s.totalPoints,
      loadedBands: s.loadedBands,
      graphReady: s.graphReady,
      ambientArcCount: s.ambientArcCount,
      focusArcCount: s.focusArcCount,
      tier: s.tier,
      sizeScale: s.sizeScale,
      autoRotate: s.autoRotate,
      showAmbientArcs: s.showAmbientArcs,
      benchRunning: s.benchRunning,
      benchResults: s.benchResults,
    }))
  );

  const graphMeta = sceneIndex.manifest?.graph;
  const latest = benchResults[0];

  return (
    <section className="telemetry card" aria-label="Stats">
      <CloseButton label="Close stats" onClick={() => useGlobeStore.getState().setShowTelemetry(false)} />
      <h2>Stats</h2>
      <dl className="facts">
        <dt>Repositories</dt>
        <dd>{group(totalPoints)}</dd>
        <dt>Map layers loaded</dt>
        <dd>{loadedBands.length || '—'}</dd>
        <dt>Dependencies</dt>
        <dd>{graphMeta ? group(graphMeta.directedEdges) : '—'}</dd>
        <dt>Main lines</dt>
        <dd>{graphReady ? group(ambientArcCount) : '—'}</dd>
        <dt>Lines for this project</dt>
        <dd>{focusArcCount || '—'}</dd>
        <dt>Device tier</dt>
        <dd>{tier}</dd>
        <dt>Frames per second</dt>
        <dd className={fps > 0 && fps < 55 ? 'is-bad' : undefined}>{fps.toFixed(0)}</dd>
      </dl>

      {graphMeta && (
        <p className="note">
          PageRank {graphMeta.pagerank.converged ? 'converged' : 'stopped'} after{' '}
          {graphMeta.pagerank.iterations} rounds. Links per project: median {graphMeta.degree.p50},
          99th percentile {graphMeta.degree.p99}, most {group(graphMeta.degree.max)}.
        </p>
      )}

      <label className="control">
        <span>Dot size</span>
        <output>{sizeScale}</output>
        <input
          type="range"
          min={8}
          max={120}
          step={2}
          value={sizeScale}
          onChange={(e) => useGlobeStore.getState().setSizeScale(Number(e.target.value))}
        />
      </label>

      <label className="control control--check">
        <input
          type="checkbox"
          checked={showAmbientArcs}
          onChange={(e) => useGlobeStore.getState().setShowAmbientArcs(e.target.checked)}
        />
        Show main dependency lines
      </label>

      <label className="control control--check">
        <input
          type="checkbox"
          checked={autoRotate}
          onChange={(e) => useGlobeStore.getState().setAutoRotate(e.target.checked)}
        />
        Turn the globe slowly
      </label>

      {SHOW_BENCHMARK && (
        <>
          <button
            className="btn"
            disabled={benchRunning || totalPoints === 0}
            onClick={() => useGlobeStore.getState().setBenchRunning(true)}
          >
            {benchRunning ? 'Measuring for 12 seconds' : 'Run speed test'}
          </button>

          {latest && (
            <p className="note" role="status">
              <strong className={latest.passed ? 'is-good' : 'is-bad'}>
                {latest.passed ? 'Passed' : 'Failed'}
              </strong>
              : {latest.dropped} of {latest.sampled} frames dropped (
              {(latest.dropRatio * 100).toFixed(2)}%), slowest {latest.worst.toFixed(0)} ms on a{' '}
              {latest.refreshHz.toFixed(0)} Hz display. {latest.headroom}× headroom,{' '}
              {latest.drawCalls} draw calls, {(latest.triangles / 1000).toFixed(0)}k triangles. The
              limit is 1% dropped and no frame over 100 ms.
            </p>
          )}
        </>
      )}
    </section>
  );
}
