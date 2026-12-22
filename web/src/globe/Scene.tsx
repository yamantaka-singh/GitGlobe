import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
// Narrow import: drei is large and its barrel file pulls in far more than this.
import { PerformanceMonitor } from '@react-three/drei/core/PerformanceMonitor';

import { Planet } from './Backdrop';
import { Marker } from './Marker';
import { Rubble } from './Rubble';
import { Sky } from './Sky';
import { live, useFraming, useGlobeMotion } from './motion';
import { useMapNames } from './useMapNames';
import { PointCloud, type PointCloudHandle } from './PointCloud';
import { ArcLayer, ArcPool, AMBIENT_STYLE, FOCUS_STYLE, type ArcEndpoints } from './ArcLayer';
import { usePicking } from './usePicking';
import { useAnchor } from './useAnchor';
import { Rig, globeCamera } from '../camera/Rig';
import { Benchmark } from '../bench/Benchmark';
import { useDeviceTier, TIER_BUDGET } from '../perf/useDeviceTier';
import { expectBytes } from '../tile/progress';
import { fetchBand, fetchManifest, fetchUndrawnNames, type LoadedBand, type TileManifest } from '../tile/loader';
import { fetchGraph, sortedRanks } from '../graph/loader';
import { neighboursOf, type RepoGraph, EDGE_SIMILAR_TO } from '../graph/format';
import { dequantisePhi, dequantiseTheta } from '../tile/format';
import { useGlobeStore } from '../store/useGlobeStore';

export const GLOBE_RADIUS = 1;
/** Lines drawn for one project. A hub has over a thousand links, and all of them
    at once hide the map. */
export const MAX_LINES = 64;
/** What a project uses gets a fair share, however many projects use it. */
const MAX_OUTGOING = 32;
/** How long the cursor rests on a project before its lines are drawn. Without a
    pause, crossing the map flashes every web under the cursor. */
const HOVER_MS = 140;
const NO_BANDS: readonly LoadedBand[] = [];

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
  sortedRanks: null as Float32Array | null,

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
  const cracked = useGlobeStore((s) => s.cracked);

  const [arrived, setBands] = useState<LoadedBand[]>([]);
  // Putting them on the planet stops the page for a moment, so it waits until
  // nothing on the loading screen moves.
  const bands = cracked ? arrived : NO_BANDS;
  const [clouds, setClouds] = useState<PointCloudHandle[]>([]);
  const [graphVersion, setGraphVersion] = useState(0);
  const cloudMap = useRef(new Map<number, PointCloudHandle>());

  useDeviceTier();
  // Regions are measured from every project, so they wait for the last band.
  const complete = bands.length > TIER_BUDGET(tier).maxBand;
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

  // ---- load tiles then graph ------------------------------------------------
  useEffect(() => {
    const ac = new AbortController();
    let cancelled = false;

    (async () => {
      try {
        const manifest = sceneIndex.manifest ?? (await fetchManifest(ac.signal));
        if (cancelled) return;
        sceneIndex.manifest = manifest;

        const maxBand = TIER_BUDGET(tier).maxBand;
        expectBytes(manifest, maxBand, useGlobeStore.getState().setLoadProgress);

        // Everything is asked for at once, then put in place in order.
        const wanted = Array.from({ length: maxBand + 1 }, (_, b) => {
          const existing = sceneIndex.bands.find((x) => x.band === b);
          return existing ?? fetchBand(manifest, b, ac.signal);
        });
        const wantedGraph =
          !sceneIndex.graph && manifest.graph
            ? fetchGraph(manifest.graph.file, manifest.layoutVersion, ac.signal)
            : null;
        const wantedNames = fetchUndrawnNames(manifest, maxBand, ac.signal);
        // A failure is reported when its turn comes, below.
        for (const p of [...wanted, wantedGraph, wantedNames]) Promise.resolve(p).catch(() => {});

        const loaded: LoadedBand[] = [];
        for (let b = 0; b <= maxBand; b++) {
          const band = await wanted[b];
          if (cancelled) return;
          loaded.push(band);
          sceneIndex.bands = [...loaded];
          setBands([...loaded]);
          const total = loaded.reduce((sum, x) => sum + x.tile.count, 0);
          useGlobeStore.getState().setLoaded(loaded.map((x) => x.band), total);
        }

        await wantedNames;
        if (cancelled) return;

        if (wantedGraph) {
          const graph = await wantedGraph;
          if (cancelled) return;
          sceneIndex.graph = graph;
          sceneIndex.sortedRanks = sortedRanks(graph);
          setGraphVersion((v) => v + 1);
          useGlobeStore.getState().setGraphReady(true, graph.ambientCount);
        }

        useGlobeStore.getState().setLoadError(null);
      } catch (err) {
        if ((err as Error).name === 'AbortError' || cancelled) return;
        // The other files have no use without this one.
        ac.abort();
        // A deploy in the middle of a load leaves files of two versions, so the
        // next try starts from a new manifest.
        sceneIndex.manifest = null;
        sceneIndex.bands = [];
        sceneIndex.graph = null;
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

    let drawn = -1;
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

      const linked = neighboursOf(graph, focus, Infinity)
        .filter((n) => n.kind !== EDGE_SIMILAR_TO)
        .sort((p, q) => q.weight - p.weight);
      const outgoing = linked.filter((n) => n.outgoing).slice(0, MAX_OUTGOING);
      const incoming = linked.filter((n) => !n.outgoing).slice(0, MAX_LINES - outgoing.length);
      const arcs: ArcEndpoints[] = [];
      const origin = a.clone();
      for (const n of [...outgoing, ...incoming]) {
        if (!sceneIndex.directionInto(n.node, b)) continue;

        arcs.push({
          a: n.outgoing ? origin : b.clone(),
          b: n.outgoing ? b.clone() : origin,
          weight: 0.35 + 0.65 * (n.weight / 32767),
          nodeA: n.outgoing ? focus : n.node,
          nodeB: n.outgoing ? n.node : focus,
          kind: (n.kind === 0 && !n.outgoing) ? 3 : n.kind,
        });
      }
      focusPool.setArcs(arcs);
      useGlobeStore.getState().setFocusArcCount(arcs.length);
    };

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
  }, [ambientPool, focusPool]);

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
      <PerformanceMonitor
        bounds={(refreshRate) => (refreshRate > 90 ? [55, 85] : [45, 58])}
        onDecline={() => {
          const s = useGlobeStore.getState();
          if (s.dprScale > 0.74) s.setDprScale(0.75);
          else if (s.dprScale > 0.56) s.setDprScale(0.55);
        }}
      />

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
