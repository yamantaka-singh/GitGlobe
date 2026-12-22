import { Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';

import { SPACE } from './globe/palette';
import { goLite } from './perf/lite';
import { TIER_BUDGET } from './perf/useDeviceTier';
import { useGlobeStore } from './store/useGlobeStore';

import { findTrouble, makeRenderer, type Trouble } from './globe/renderer';
import { Scene } from './globe/Scene';
import { Hud } from './ui/Hud';

const DEV = import.meta.env.DEV;

// Set to true when performance debugging is needed
const SHOW_PERF = false;

/** Automatic rebuilds allowed after a lost WebGL context, before giving up. */
const MAX_GL_RECOVERIES = 2;
/** A context lost this soon was lost to the work of the start, and not to a phone that wants its memory back. */
const START_MS = 30_000;
/** The browser has this long to give a lost context back. */
const RESTORE_MS = 8000;

/**
 * Renderer config is a decision, not a default (web3d-scene-architect Rule 3):
 *
 *  - `dpr` — uncapped devicePixelRatio on a 3x display is 9x the fragments, so
 *    the device tier caps it, and it steps down if the frame rate falls.
 *  - `alpha: false` — the canvas covers the viewport and paints its own
 *    background, so there is no blend pass to pay for.
 *  - `frameloop="always"` once the loading glass breaks — there is continuous idle rotation and a benchmark
 *    that must record real frame deltas. "demand" would produce the classic
 *    "it only animates when I move the mouse" bug.
 *  - `depth: true`, near/far kept tight — a 0.01..100 range on a unit sphere
 *    keeps depth precision high enough that the core sphere occludes cleanly.
 */
export function App() {
  const wrapper = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [trouble, setTrouble] = useState<Trouble | null>(findTrouble);
  const entered = useGlobeStore((s) => s.entered);
  // Behind the glass nothing moves. Drawing the same picture over and over would only
  // keep the graphics chip from the glass, and a phone has one chip for both.
  // A slow one does not even manage both while the pieces fall: `Scene` then sets the pace.
  const isWaiting = useGlobeStore((s) => !(s.isSlow ? s.glassGone : s.shattered) && s.loadError === null);
  const dprCap = useGlobeStore((s) => TIER_BUDGET(s.tier).dprCap);
  const dprScale = useGlobeStore((s) => s.dprScale);
  const [contextLost, setContextLost] = useState(false);
  // Bumping this remounts the canvas, which is what actually rebuilds the GPU
  // resources a context loss destroyed.
  const [glKey, setGlKey] = useState(0);
  // If the context keeps dying the device is genuinely out of memory, and
  // rebuilding 198,731 points on every restore would just lose it again in a
  // loop. After a couple of attempts, stop and leave the notice up.
  const recoveries = useRef(0);
  /** When the page was last out of sight. */
  const hiddenAt = useRef(-Infinity);
  const restoreTimer = useRef(0);

  // The next start is a lighter one, or it would end in the same way.
  useEffect(() => {
    if (trouble?.cause === 'stopped') goLite();
  }, [trouble]);

  // Stop rendering when the canvas is off-screen or the tab is backgrounded.
  // Free performance, and the difference between a page that drains a laptop
  // battery and one that doesn't.
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0 });
    io.observe(el);
    const onVisibility = () => {
      hiddenAt.current = performance.now();
      setVisible(!document.hidden && document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (trouble) {
    return (
      <div className="app">
        {/* A crawler without a GPU reads this, so it says what the site is. It scrolls on a short screen. */}
        <div className="app__fallback" role="alert" style={{ maxHeight: '100%', overflowY: 'auto' }}>
          <h1>Find open-source projects near the ones you know</h1>
          <p>200,000 GitHub projects on one planet. Projects that do the same work share the same ground.</p>
          {trouble.cause === 'stopped' ? (
            <>
              <p>
                The graphics of this device stopped while the map was loading, and the browser now holds
                the map back for some minutes.
              </p>
              <p className="muted">Wait three minutes, then try again. The map then starts with less detail.</p>
            </>
          ) : (
            <>
              <p>
                The map needs WebGL 2, and this browser or its graphics chip does not offer it. You can
                still browse the projects by topic.
              </p>
              <p className="muted">
                To see the map on a phone, update Chrome and Android System WebView, or try Firefox. On a
                computer, switch on hardware acceleration in the browser's settings.
              </p>
            </>
          )}
          {trouble.reason && <p className="note">The browser says: {trouble.reason}</p>}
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

  return (
    <div className={entered ? 'app' : 'app app--intro'} ref={wrapper}>
      <Canvas
        key={glKey}
        frameloop={!visible ? 'never' : isWaiting ? 'demand' : 'always'}
        dpr={Math.min(window.devicePixelRatio, dprCap) * dprScale}
        flat
        gl={(defaults) => makeRenderer({
          ...defaults,
          // The planet's edge and the rubble need it on an ordinary screen. On a
          // sharp one the pixels are small enough, and it would cost four times more.
          antialias: window.devicePixelRatio < 2,
          alpha: false,
          depth: true,
          stencil: false,
          powerPreference: 'high-performance',
        } as Parameters<typeof makeRenderer>[0], setTrouble)}
        camera={{ fov: 40, near: 0.0001, far: 100, position: [0, 0.7, 2.6] }}
        onCreated={({ gl }) => {
          gl.setClearColor(new THREE.Color(SPACE), 1);
          const startedAt = performance.now();

          // The browser drops the WebGL context on memory pressure and — most
          // commonly — when iOS Safari backgrounds the tab for a while. The
          // default action of `webglcontextlost` is to make the loss permanent:
          // without preventDefault the context is never restored, and the user
          // returns from another app to a black rectangle that only a manual
          // reload fixes. Calling preventDefault is what makes the browser
          // willing to hand the context back.
          const canvas = gl.domElement;
          // 3D content is opaque to assistive technology — a screen reader
          // finds an unlabelled graphics element it cannot describe. Everything
          // meaningful (search, domain tabs, the detail panel) already exists in
          // the DOM, so hide the canvas rather than announcing a black box.
          canvas.setAttribute('aria-hidden', 'true');

          // Disposing the previous renderer during a remount fires
          // `webglcontextlost` on the canvas being thrown away. That event is
          // about a dead element, not the live one, and acting on it put the
          // notice straight back up over a scene that had already recovered.
          const isStale = () => !canvas.isConnected;

          const onLost = (e: Event) => {
            e.preventDefault();
            if (isStale()) return;
            setContextLost(true);
            if (performance.now() - startedAt > START_MS || hiddenAt.current > startedAt) return;
            goLite();
            const { tier, setTier } = useGlobeStore.getState();
            if (tier === 'high') setTier('mid');
            restoreTimer.current = window.setTimeout(setTrouble, RESTORE_MS, { cause: 'stopped', reason: '' });
          };

          // Restoring the context is not the same as restoring the scene.
          //
          // Losing the context destroys every GPU resource with it — the point
          // buffers, the baked planet texture, the compiled shaders. three.js
          // does not re-upload them for an existing scene graph, so clearing
          // the overlay on `webglcontextrestored` only revealed an empty globe
          // and the message's "reload the page" was the sole real cure.
          // Remounting the canvas rebuilds all of it, which is the reload,
          // minus the user having to know to do it.
          const onRestored = () => {
            if (isStale()) return;
            window.clearTimeout(restoreTimer.current);
            if (recoveries.current >= MAX_GL_RECOVERIES) return; // leave the notice up
            recoveries.current += 1;
            setContextLost(false);
            setGlKey((k) => k + 1);
          };
          canvas.addEventListener('webglcontextlost', onLost);
          canvas.addEventListener('webglcontextrestored', onRestored);
        }}
      >
        <Suspense fallback={null}>
          <Scene />
        </Suspense>
        {DEV && SHOW_PERF && <PerfOverlay />}
      </Canvas>
      {contextLost && (
        <div className="app__fallback" role="status">
          <p>Restoring the globe…</p>
          <p className="muted">
            If this doesn't clear in a few seconds, reload the page.
          </p>
        </div>
      )}
      <Hud />
    </div>
  );
}

/**
 * r3f-perf is a dev dependency and must never reach the production bundle.
 * Lazy-importing it inside a DEV guard means the tree-shaken build has no
 * reference to it at all.
 */
function PerfOverlay() {
  const [Comp, setComp] = useState<ComponentType<{ position?: string }> | null>(null);
  useEffect(() => {
    let alive = true;
    import('r3f-perf')
      .then((m) => alive && setComp(() => m.Perf as unknown as ComponentType<{ position?: string }>))
      .catch(() => {
        /* optional dependency */
      });
    return () => {
      alive = false;
    };
  }, []);
  return Comp ? <Comp position="top-right" /> : null;
}
