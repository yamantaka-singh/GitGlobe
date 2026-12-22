import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { useShallow } from 'zustand/react/shallow';

import { useGlobeStore } from '../store/useGlobeStore';
import { globeCamera } from '../camera/Rig';
import { sceneIndex } from '../globe/Scene';
import { DOMAIN_PALETTE } from '../globe/palette';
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

/**
 * Chrome is deliberately thin: a bar for finding things, and the map's legend.
 * Diagnostics live behind a toggle.
 */
export function Hud() {
  const resetView = () => void globeCamera.reset(useGlobeStore.getState().reducedMotion);

  const entered = useGlobeStore((s) => s.entered);
  const activeDomain = useGlobeStore((s) => s.activeDomain);
  const showTelemetry = useGlobeStore((s) => s.showTelemetry);

  const domains = sceneIndex.manifest?.domains ?? [];

  const flyToDomain = (index: number) => {
    const store = useGlobeStore.getState();
    if (index === store.activeDomain) {
      store.setActiveDomain(-1);
      resetView();
      return;
    }
    store.setActiveDomain(index);
    const clusters = (sceneIndex.manifest?.clusters ?? []).filter((c) => c.domain === index);
    if (clusters.length === 0) return;
    const dirs = clusters.map((c) => {
      const st = Math.sin(c.theta);
      return new THREE.Vector3(st * Math.cos(c.phi), Math.cos(c.theta), st * Math.sin(c.phi));
    });
    void globeCamera.flyToDirections(dirs, { padding: 0.12 });
  };

  return (
    // `main` rather than `div`: with the canvas hidden from assistive tech, this
    // subtree is the only content a screen reader has, so it needs to be the
    // page's main landmark rather than an anonymous container.
    <main className="hud">
      <Intro />
      {entered && <Reticle />}

      <header className={`topbar${entered ? '' : ' topbar--hidden'}`}>
        <button
          className="wordmark"
          onClick={() => {
            useGlobeStore.getState().setActiveDomain(-1);
            useGlobeStore.getState().setSelected(-1);
            resetView();
          }}
        >
          GitGlobe
        </button>

        <SearchBox />

        <button className="btn" onClick={() => useGlobeStore.getState().setTutorialOpen(true)}>
          Help
        </button>

        <button
          className="btn"
          onClick={() => useGlobeStore.getState().setShowTelemetry(!showTelemetry)}
          aria-pressed={showTelemetry}
        >
          Stats
        </button>

        {/* The map's legend: each region's colour, and a filter for it. */}
        <nav className="tabs" aria-label="Regions">
          <button
            aria-pressed={activeDomain === -1}
            onClick={() => {
              useGlobeStore.getState().setActiveDomain(-1);
              resetView();
            }}
          >
            All regions
          </button>
          {domains.map((d, i) => (
            <button key={d} aria-pressed={activeDomain === i} onClick={() => flyToDomain(i)}>
              <span className="swatch" style={{ background: DOMAIN_PALETTE[i] }} />
              {d}
            </button>
          ))}
        </nav>
      </header>

      {entered && showTelemetry && <Telemetry />}
      {entered && <RepoDetailPanel />}
      {entered && <Tutorial />}
      {entered && <CursorReadout />}
    </main>
  );
}

function CursorReadout() {
  const selectedId = useGlobeStore((s) => s.selectedId);
  const hoveredId = useGlobeStore((s) => s.hoveredId);
  const tutorialOpen = useGlobeStore((s) => s.tutorialOpen);

  // The walkthrough says the same thing at more length.
  if (selectedId !== -1 || tutorialOpen) return null;

  // Two hints, one per input model, switched in CSS on `(hover: none)`. A phone
  // has no scroll wheel and no hover, so the desktop copy was instructing touch
  // users to do two things their device cannot do.
  return (
    <p className="readout">
      {hoveredId >= 0 ? (
        'Click to open this project'
      ) : (
        <>
          <span className="readout__pointer">Drag to turn, scroll to zoom, click to open</span>
          <span className="readout__touch">Drag to turn, pinch to zoom, tap to open</span>
        </>
      )}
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
