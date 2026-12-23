import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
// Narrow import: drei is large and its barrel file pulls in far more than this.
import { PerformanceMonitor } from '@react-three/drei/core/PerformanceMonitor';

import { Planet } from './Backdrop';
import { whenFinished } from './finished';
import { Marker } from './Marker';
import { Rubble } from './Rubble';
import { Sky } from './Sky';
import { live, useFraming, useGlobeMotion } from './motion';
import { useMapNames } from './useMapNames';
import { PointCloud, type PointCloudHandle } from './PointCloud';
import { ArcLayer, ArcPool, AMBIENT_STYLE, FOCUS_STYLE, type ArcEndpoints } from './ArcLayer';
import { usePicking } from './usePicking';
import { useAnchor } from './useAnchor';
import { goToProject } from '../camera/goTo';
import { Rig, globeCamera } from '../camera/Rig';
import { Benchmark } from '../bench/Benchmark';
import { useDeviceTier, TIER_BUDGET } from '../perf/useDeviceTier';
import { fetchManifest, type LoadedBand, type TileManifest } from '../tile/loader';
import { type Load, loadOpening, loadRest } from '../tile/order';
import type { RepoGraph } from '../graph/format';
import { linesOf, MAX_LINES } from '../graph/links';
import { dequantisePhi, dequantiseTheta } from '../tile/format';
import { useGlobeStore } from '../store/useGlobeStore';

export const GLOBE_RADIUS = 1;
/** Places in `ARC_KIND_COLOR`. */
const ARC_KIND = { dependency: 0, together: 2, dependent: 3 } as const;
/** How long the cursor rests on a project before its lines are drawn. Without a
    pause, crossing the map flashes every web under the cursor. */
const HOVER_MS = 140;
const NO_BANDS: readonly LoadedBand[] = [];
/** While the map loads, each change is drawn this many times: what arrives with it is ready a frame later. */
const DRAWS_PER_CHANGE = 4;
/** Milliseconds between two pictures of the planet on a slow phone, while the first screen comes in. */
const FALL_PACE_MS = 50;

export interface PointRef {
  id: number;
  repoId: number;
  band: number;
  domain: number;
  /** Index into the manifest's clusters. */
  cluster: number;
  direction: THREE.Vector3;
}

/**
 * Populated once tiles and graph load. Read directly by the HUD and reticle
 * rather than mirrored into React state — this data is large, immutable, and
 * read at 60Hz, none of which suits a store.
 */
export const sceneIndex = {
  manifest: null as TileManifest | null,
  bands: [] as LoadedBand[],
  graph: null as RepoGraph | null,

  resolve(globalId: number): PointRef | null {
    if (globalId < 0) return null;
    for (const b of this.bands) {
      const local = globalId - b.idOffset;
      if (local < 0 || local >= b.tile.count) continue;
      const theta = dequantiseTheta(b.tile.thetaQ[local]);
      const phi = dequantisePhi(b.tile.phiQ[local]);
      const st = Math.sin(theta);
      return {
        id: globalId,
        repoId: b.tile.repoId[local],
        band: b.band,
        domain: b.tile.domain[local],
        cluster: b.cluster[local],
        direction: new THREE.Vector3(st * Math.cos(phi), Math.cos(theta), st * Math.sin(phi)),
      };
    }
    return null;
  },

  /** Unit direction for a node id, written into `out` to avoid allocating. */
  directionInto(globalId: number, out: THREE.Vector3): boolean {
    for (const b of this.bands) {
      const local = globalId - b.idOffset;
      if (local < 0 || local >= b.tile.count) continue;
      const theta = dequantiseTheta(b.tile.thetaQ[local]);
      const phi = dequantisePhi(b.tile.phiQ[local]);
      const st = Math.sin(theta);
      out.set(st * Math.cos(phi), Math.cos(theta), st * Math.sin(phi));
      return true;
    }
    return false;
  },
};

export function Scene() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const tier = useGlobeStore((s) => s.tier);
  const loadAttempt = useGlobeStore((s) => s.loadAttempt);
  const showAmbientArcs = useGlobeStore((s) => s.showAmbientArcs);
  const planetWanted = useGlobeStore((s) => s.planetWanted);

  const [arrived, setBands] = useState<LoadedBand[]>([]);
  // Putting them on the planet stops the page for a moment, so it waits until
  // everything is here and the light on the loading screen holds still.
  const bands = planetWanted ? arrived : NO_BANDS;
  const [clouds, setClouds] = useState<PointCloudHandle[]>([]);
  const [graphVersion, setGraphVersion] = useState(0);
  const cloudMap = useRef(new Map<number, PointCloudHandle>());

  useDeviceTier();
  // The first bands come all at once, when the map can open.
  const complete = bands.length > 0;
  useFraming();
  useGlobeMotion(complete);
  useAnchor(GLOBE_RADIUS);
  useMapNames();

  const ambientPool = useMemo(
    () => new ArcPool(TIER_BUDGET(tier).ambientArcs, GLOBE_RADIUS, AMBIENT_STYLE),
    [tier],
  );
  const focusPool = useMemo(() => new ArcPool(MAX_LINES, GLOBE_RADIUS, FOCUS_STYLE), []);

  useEffect(() => () => ambientPool.dispose(), [ambientPool]);
  useEffect(() => () => focusPool.dispose(), [focusPool]);

  // ---- load what opens the map, then the rest ------------------------------------------------
  useEffect(() => {
    const ac = new AbortController();
    let cancelled = false;

    (async () => {
      try {
        const manifest = sceneIndex.manifest ?? (await fetchManifest(ac.signal));
        if (cancelled) return;
        sceneIndex.manifest = manifest;

        const load: Load = {
          manifest,
          maxBand: TIER_BUDGET(tier).maxBand,
          known: sceneIndex.bands,
          signal: ac.signal,
          onBand: (band) => {
            if (cancelled) return;
            if (!sceneIndex.bands.some((x) => x.band === band.band)) sceneIndex.bands = [...sceneIndex.bands, band];
            const placed = sceneIndex.bands;
            setBands(placed);
            useGlobeStore.getState().setLoaded(
              placed.map((x) => x.band),
              placed.reduce((sum, x) => sum + x.tile.count, 0),
            );
            // A smaller project may be open already, from search. Now there is a place to fly to.
            const { selectedId, revealed } = useGlobeStore.getState();
            if (revealed && selectedId >= band.idOffset && selectedId < band.idOffset + band.tile.count) goToProject(selectedId);
          },
          onGraph: (graph) => {
            sceneIndex.graph = graph;
            setGraphVersion((v) => v + 1);
            useGlobeStore.getState().setGraphReady(true, graph.ambientCount);
          },
        };
        const opened = await loadOpening(load, location.search);
        if (cancelled) return;
        useGlobeStore.getState().setCanOpen();
        void loadRest(load, opened);
        useGlobeStore.getState().setLoadError(null);
      } catch (err) {
        if ((err as Error).name === 'AbortError' || cancelled) return;
        // The other files have no use without this one.
        ac.abort();
        // A deploy in the middle of a load leaves files of two versions, so the
        // next try starts from a new manifest.
        sceneIndex.manifest = null;
        sceneIndex.bands = [];
        useGlobeStore.getState().setLoadError((err as Error).message);
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [tier, loadAttempt]);

  // ---- ambient backbone -----------------------------------------------------
  useEffect(() => {
    const graph = sceneIndex.graph;
    if (!graph || bands.length === 0) return;

    if (!showAmbientArcs) {
      ambientPool.clear();
      return;
    }

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const arcs: ArcEndpoints[] = [];
    const limit = Math.min(graph.ambientCount, ambientPool.capacity);

    for (let i = 0; i < limit; i++) {
      const nodeA = graph.ambient[i * 2];
      const nodeB = graph.ambient[i * 2 + 1];
      // Endpoints can fall outside the loaded LOD bands on a low tier. Skipping
      // is correct — an arc to a node that isn't drawn points at nothing.
      if (!sceneIndex.directionInto(nodeA, a) || !sceneIndex.directionInto(nodeB, b)) continue;
      arcs.push({
        a: a.clone(),
        b: b.clone(),
        weight: 1 - i / limit,
        nodeA,
        nodeB,
        kind: -1,
      });
    }

    ambientPool.setArcs(arcs);
    useGlobeStore.getState().setGraphReady(true, arcs.length);
  }, [graphVersion, bands, showAmbientArcs, ambientPool]);

  // ---- lines of the open project, or the one under the cursor ---------------
  useEffect(() => {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();

    let drawn = NaN; // nothing yet, not even that no project is open
    let timer = 0;
    const draw = (focus: number) => {
      if (focus === drawn) return;
      drawn = focus;
      live.uGrow.value = 0;
      ambientPool.setFocus(focus);

      const graph = sceneIndex.graph;
      if (!graph || focus < 0 || !sceneIndex.directionInto(focus, a)) {
        focusPool.clear();
        useGlobeStore.getState().setFocusArcCount(0);
        return;
      }

      const arcs: ArcEndpoints[] = [];
      const origin = a.clone();
      for (const { node, weight, relation } of linesOf(graph, focus)) {
        if (!sceneIndex.directionInto(node, b)) continue;

        const isOut = relation !== 'dependent';
        arcs.push({
          a: isOut ? origin : b.clone(),
          b: isOut ? b.clone() : origin,
          weight: 0.35 + 0.65 * (weight / 32767),
          nodeA: isOut ? focus : node,
          nodeB: isOut ? node : focus,
          kind: ARC_KIND[relation],
        });
      }
      focusPool.setArcs(arcs);
      useGlobeStore.getState().setFocusArcCount(arcs.length);
    };

    // This runs again when the lines or more projects arrive, and one may be open by then.
    const { selectedId, hoveredId } = useGlobeStore.getState();
    draw(selectedId >= 0 ? selectedId : hoveredId);

    const unsubscribe = useGlobeStore.subscribe((state, prev) => {
      if (state.hoveredId === prev.hoveredId && state.selectedId === prev.selectedId) return;
      window.clearTimeout(timer);
      // An open project keeps its lines while the cursor moves over others.
      if (state.selectedId >= 0) draw(state.selectedId);
      else if (state.hoveredId < 0) draw(-1);
      else timer = window.setTimeout(draw, HOVER_MS, state.hoveredId);
    });

    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [ambientPool, focusPool, graphVersion, bands]);

  // ---- point clouds ---------------------------------------------------------
  const handleReady = useCallback((handle: PointCloudHandle) => {
    cloudMap.current.set(handle.idOffset, handle);
    setClouds([...cloudMap.current.values()]);
  }, []);

  const handleDispose = useCallback((idOffset: number) => {
    cloudMap.current.delete(idOffset);
    setClouds([...cloudMap.current.values()]);
  }, []);

  usePicking(clouds, true);

  // ---- while the map loads: draw what changed, and say when it is there ----------
  const revealed = useGlobeStore((s) => s.revealed);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!revealed) invalidate(DRAWS_PER_CHANGE);
  }, [revealed, bands, clouds, graphVersion, invalidate]);

  const settled = useGlobeStore((s) => s.settled);
  const isSlow = useGlobeStore((s) => s.isSlow);
  useEffect(() => {
    if (!isSlow || !revealed || settled) return;
    const timer = window.setInterval(() => invalidate(), FALL_PACE_MS);
    return () => window.clearInterval(timer);
  }, [isSlow, revealed, settled, invalidate]);

  const isPlaced = complete && clouds.length === bands.length;
  const draws = useRef(0);
  useFrame(() => {
    if (!isPlaced) draws.current = 0;
    else if (draws.current < DRAWS_PER_CHANGE && ++draws.current === DRAWS_PER_CHANGE - 1) {
      const context = gl.getContext() as WebGL2RenderingContext;
      void whenFinished(context).then(() => useGlobeStore.getState().setPlanetDrawn());
    }
  });

  // Compile every program during load rather than mid-interaction. A shader
  // that first appears when the user hovers freezes for 100-300ms.
  useEffect(() => {
    if (clouds.length === 0) return;
    gl.compile(scene, camera);
  }, [clouds, graphVersion, gl, scene, camera]);

  // ---- click to select ------------------------------------------------------
  useEffect(() => {
    const el = gl.domElement;
    const down = { x: 0, y: 0, at: 0, touch: false };
    // A mouse holds within 5px; a finger does not. Anything under ~10px reads a
    // normal tap as a drag and drops it, which is half of why nodes felt
    // impossible to grab on a phone.
    const MOUSE_SLOP_PX = 5;
    const TOUCH_SLOP_PX = 12;
    const CLICK_MAX_MS = 400;

    const onPointerDown = (e: PointerEvent) => {
      down.x = e.clientX;
      down.y = e.clientY;
      down.at = performance.now();
      down.touch = e.pointerType !== 'mouse';
    };
    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const slop = down.touch ? TOUCH_SLOP_PX : MOUSE_SLOP_PX;
      if (moved > slop || performance.now() - down.at > CLICK_MAX_MS) return;

      const store = useGlobeStore.getState();
      const id = store.hoveredId;
      // Clicking empty space clears the pin rather than doing nothing.
      if (id < 0) {
        store.setSelected(-1);
        return;
      }
      store.setSelected(id === store.selectedId ? -1 : id);
      const ref = sceneIndex.resolve(id);
      if (ref) void globeCamera.flyToDirections([ref.direction], { padding: 0.05 });
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointerup', onPointerUp);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerup', onPointerUp);
    };
  }, [gl]);

  // Fill rate is the thing that actually moves under load here. Points are sized
  // in screen space, so zooming in multiplies the shaded pixels per point while
  // the geometry cost stays flat — the scene goes fragment-bound and the frame
  // rate falls even though nothing was added. Scaling the pixel ratio is the
  // cheapest lever (quadratic in fragments) and, unlike dropping a tier, it
  // costs a little sharpness rather than 155,000 repositories.
  // The ratio itself is set on the canvas, in App. Two owners fought over it: a
  // phone's address bar sliding away put it back to full, then this lowered it.
  //
  // A resized buffer starts blank. Drawing at once keeps that off the screen.
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  useLayoutEffect(() => {
    gl.render(scene, camera);
  }, [gl, scene, camera, size, dpr]);

  return (
    <>
      {/* Fill-rate governor — monotonic, and deliberately not continuous.
          Changing the pixel ratio resizes the drawing buffer, and a fresh
          buffer starts blank, so every adjustment costs one black frame. The
          first version of this called `setDprScale` from `onChange`, which on
          any device sitting near the fps bounds oscillates: the factor drifts
          up, then down, then up, reallocating the buffer every couple of
          seconds. That is the periodic black flash and the "stars twinkling"
          on Safari and low-end phones — the starfield has no animation at all,
          so the only thing that can make it shimmer is the buffer being
          rebuilt underneath it.

          So: step down only, never back up, and at most twice. Two
          reallocations per session worst case instead of an endless cycle, and
          oscillation is impossible by construction rather than by tuning.
          ponytail: no recovery path — quality never climbs back within a
          session. Add one only if a device is seen stuck at 0.55 after the
          load that caused it has passed. */}
      {settled && <PerformanceMonitor
        bounds={(refreshRate) => (refreshRate > 90 ? [55, 85] : [45, 58])}
        onDecline={() => {
          const s = useGlobeStore.getState();
          if (s.dprScale > 0.74) s.setDprScale(0.75);
          else if (s.dprScale > 0.56) s.setDprScale(0.55);
        }}
      />}

      {/* STATIC — never changes */}
      <Sky />
      <Planet radius={GLOBE_RADIUS} bands={complete ? bands : NO_BANDS} />

      {/* DRIVEN — the single owner of the camera */}
      <Rig radius={GLOBE_RADIUS} />

      {/* INTERACTIVE — one draw call per LOD band, one per arc pool */}
      {bands.map((band) => (
        <PointCloud
          key={band.band}
          band={band}
          radius={GLOBE_RADIUS}
          onReady={handleReady}
          onDispose={handleDispose}
        />
      ))}
      <ArcLayer pool={ambientPool} radius={GLOBE_RADIUS} />
      <ArcLayer pool={focusPool} radius={GLOBE_RADIUS} />

      <Marker kind="cursor" />
      <Marker kind="selected" />
      <Rubble />

      <Benchmark />
    </>
  );
}
