import { create } from 'zustand';

import { hasMapAlready } from '../loading/cached';

export type Tier = 'low' | 'mid' | 'high';

export interface BenchResult {
  label: string;
  frames: number;
  durationMs: number;
  /** Detected display refresh, from the median warmup interval. */
  refreshHz: number;
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  worst: number;
  /** Frames that missed their vsync slot — the real definition of "not 60fps". */
  dropped: number;
  sampled: number;
  dropRatio: number;
  /** How many times the scene fits into one frame. 1x means no margin at all. */
  headroom: number;
  drawCalls: number;
  triangles: number;
  points: number;
  passed: boolean;
}

/** Screen-space position of the hovered node, for the reticle. */
export interface ScreenAnchor {
  x: number;
  y: number;
  visible: boolean;
}

interface GlobeState {
  // --- data ---
  totalPoints: number;
  /** The map has all it needs to open. The rest follows: smaller dots, names, lines and scores. */
  canOpen: boolean;
  /** Every name that will come is here, whether they all arrived or not. */
  namesSettled: boolean;
  /** Goes up when names or scores arrive after the map has opened. */
  arrivals: number;
  graphReady: boolean;
  /** The lines did not load, so nothing may claim that a project has none. */
  graphFailed: boolean;
  loadError: string | null;
  /** 0-1, by bytes. Drives the loading screen. */
  loadProgress: number;
  /** Goes up by one for each "Try again", and starts the load over. */
  loadAttempt: number;
  /** The first picture of the bare planet is there, so the drawn one can go. */
  skyDrawn: boolean;
  /** The map can open, so the planet is made, between the letters of the loading screen. */
  planetWanted: boolean;
  /** The planet comes forward, and the first screen with it. */
  revealed: boolean;
  /** The graphics chip has finished the planet, and not only been told to make it. */
  planetDrawn: boolean;
  /** The planet stands in its place, so heavy work may go on. */
  settled: boolean;
  /** The browser had the code already, so the map opens without the word and the slow arrival. */
  isQuick: boolean;
  /** A phone that took long to make the planet. */
  isSlow: boolean;

  // --- interaction ---
  hoveredId: number;
  selectedId: number;
  /** The topic last gone to, as its cluster, until a project opens or a region is chosen. -1 for none. */
  topic: number;
  cameraBusy: boolean;
  anchor: ScreenAnchor;

  // --- rendering knobs ---
  tier: Tier;
  /**
   * Continuous fill-rate release valve, 0.55–1, multiplied into the tier's DPR
   * cap. Zooming in makes every point cover far more pixels, and the scene is
   * fragment-bound long before it is geometry-bound — so this is the lever that
   * should move under load, not the node count.
   */
  dprScale: number;
  autoRotate: boolean;
  reducedMotion: boolean;
  showGrid: boolean;
  /** -1 = every domain. Anything else dims the rest to near-invisible. */
  activeDomain: number;
  /** The globe stays still behind the intro until the user commits to entering. */
  entered: boolean;
  showTelemetry: boolean;
  /** First-run walkthrough. Re-openable from the topbar afterwards. */
  tutorialOpen: boolean;

  // --- benchmark ---
  benchRunning: boolean;
  benchResults: BenchResult[];

  setLoaded: (points: number) => void;
  setCanOpen: () => void;
  setNamesSettled: () => void;
  addArrival: () => void;
  setGraphReady: (ready: boolean) => void;
  setGraphFailed: () => void;
  setLoadError: (message: string | null) => void;
  setLoadProgress: (share: number) => void;
  retryLoad: () => void;
  setSkyDrawn: () => void;
  /** The data takes its time after all, so the word comes up. */
  setNotQuick: () => void;
  setPlanetWanted: (on: boolean) => void;
  setRevealed: (on: boolean) => void;
  setPlanetDrawn: () => void;
  setSettled: () => void;
  setSlow: () => void;
  setHovered: (id: number) => void;
  setSelected: (id: number) => void;
  setTopic: (cluster: number) => void;
  setCameraBusy: (busy: boolean) => void;
  setAnchor: (anchor: ScreenAnchor) => void;
  setTier: (tier: Tier) => void;
  setDprScale: (dprScale: number) => void;
  setAutoRotate: (on: boolean) => void;
  setReducedMotion: (on: boolean) => void;
  setShowGrid: (on: boolean) => void;
  setActiveDomain: (domain: number) => void;
  setEntered: (entered: boolean) => void;
  setShowTelemetry: (on: boolean) => void;
  setTutorialOpen: (open: boolean) => void;
  setBenchRunning: (running: boolean) => void;
  pushBenchResult: (result: BenchResult) => void;
}


export const useGlobeStore = create<GlobeState>((set) => ({
  totalPoints: 0,
  canOpen: false,
  namesSettled: false,
  arrivals: 0,
  graphReady: false,
  graphFailed: false,
  loadError: null,
  loadProgress: 0,
  loadAttempt: 0,
  skyDrawn: false,
  planetWanted: false,
  revealed: false,
  planetDrawn: false,
  settled: false,
  isQuick: hasMapAlready(),
  isSlow: false,

  hoveredId: -1,
  selectedId: -1,
  topic: -1,
  cameraBusy: false,
  anchor: { x: 0, y: 0, visible: false },

  tier: 'high',
  dprScale: 1,
  autoRotate: true,
  // Known from the start: the loading screen moves before the scene is there to ask.
  reducedMotion: typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  showGrid: true,
  activeDomain: -1,
  entered: false,
  showTelemetry: false,
  tutorialOpen: false,

  benchRunning: false,
  benchResults: [],

  setLoaded: (totalPoints) => set({ totalPoints }),
  setCanOpen: () => set({ canOpen: true }),
  setNamesSettled: () => set({ namesSettled: true }),
  addArrival: () => set((s) => ({ arrivals: s.arrivals + 1 })),
  setGraphReady: (graphReady) => set({ graphReady }),
  setGraphFailed: () => set({ graphFailed: true }),
  setLoadError: (loadError) => set({ loadError }),
  // Whole percents only: chunks arrive far faster than anyone can read.
  setLoadProgress: (share) =>
    set((s) => {
      const loadProgress = Math.round(share * 100) / 100;
      return s.loadProgress === loadProgress ? s : { loadProgress };
    }),
  // Counts left over from the failed load would make the new one look finished.
  retryLoad: () =>
    set((s) => ({
      loadError: null,
      loadProgress: 0,
      loadAttempt: s.loadAttempt + 1,
      totalPoints: 0,
      canOpen: false,
      planetWanted: false,
      revealed: false,
      planetDrawn: false,
      settled: false,
      isQuick: false,
    })),
  setSkyDrawn: () => set({ skyDrawn: true }),
  setNotQuick: () => set({ isQuick: false }),
  setPlanetWanted: (planetWanted) => set({ planetWanted }),
  setRevealed: (revealed) => set({ revealed }),
  setPlanetDrawn: () => set({ planetDrawn: true }),
  setSettled: () => set({ settled: true }),
  // The frame rate would bring it down to this anyway, after some seconds of stutter.
  setSlow: () => set((s) => ({ isSlow: true, dprScale: Math.min(s.dprScale, 0.75) })),
  // Guarded so a 30Hz pick loop doesn't publish an identical value and wake
  // every subscriber for nothing.
  setHovered: (id) => set((s) => (s.hoveredId === id ? s : { hoveredId: id })),
  // One update for both, or the address would pass through a place that nobody opened.
  setSelected: (selectedId) => set(selectedId >= 0 ? { selectedId, topic: -1 } : { selectedId }),
  setTopic: (topic) => set({ topic, selectedId: -1 }),
  setCameraBusy: (cameraBusy) => set({ cameraBusy }),
  setAnchor: (anchor) =>
    set((s) =>
      s.anchor.visible === anchor.visible &&
      Math.abs(s.anchor.x - anchor.x) < 0.5 &&
      Math.abs(s.anchor.y - anchor.y) < 0.5
        ? s
        : { anchor },
    ),
  setTier: (tier) => set({ tier }),
  // Guarded: PerformanceMonitor fires often and an identical value would wake
  // every subscriber and re-run the pixel-ratio effect for nothing.
  setDprScale: (dprScale) =>
    set((s) => (Math.abs(s.dprScale - dprScale) < 0.01 ? s : { dprScale })),
  setAutoRotate: (autoRotate) => set({ autoRotate }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setShowGrid: (showGrid) => set({ showGrid }),
  setActiveDomain: (activeDomain) => set({ activeDomain }),
  setEntered: (entered) => set({ entered }),
  setShowTelemetry: (showTelemetry) => set({ showTelemetry }),
  setTutorialOpen: (tutorialOpen) => set({ tutorialOpen }),
  setBenchRunning: (benchRunning) => set({ benchRunning }),
  pushBenchResult: (result) => set((s) => ({ benchResults: [result, ...s.benchResults].slice(0, 8) })),
}));
