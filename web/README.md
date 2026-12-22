# GitGlobe — Phase 0: prove the renderer

One question, answered before anything else gets built: **can a browser draw a
hundred thousand — then a million — repositories on a sphere at 60fps, with a
live connection web, accurate hover-picking, and a smooth camera?**

No real data yet. If the answer is no, we find out in a day and switch renderers
([ADR-001](../docs/ARCHITECTURE.md#adr-001-renderer--threejs-vs-deckgl)) with the
entire data layer untouched.

---

## Run it

```bash
cd web
npm install
npm run setup     # generates the world (100k nodes + graph) and verifies it
npm run dev
```

Drag to orbit, scroll to zoom. **Hover a node** to see its identity and light up
its connections; **click** to pin it. `↳ top hub` flies to the single most
depended-upon repository in the graph.

Hit `◈ run benchmark`. That is the exit criterion, measured rather than
eyeballed.

### The stress run — this is the one that matters

```bash
npm run gen:world:stress    # 1,000,000 nodes
```

100k is the comfortable default for iterating on the look. **1M is the number
Phase 0 exists to prove.** A renderer that holds 60fps at 100k and collapses at
1M has not passed.

---

## What the world generator produces

```
public/tiles/
  manifest.json   layout version, bands, domains, cluster centres, graph stats
  band-0.bin      top 2% by PageRank      — always loaded
  band-1.bin      next 18%
  band-2.bin      the remaining 80%
  graph.bin       PageRank + CSR adjacency + the ambient backbone
```

Nothing here is uniform noise, deliberately. Positions come from **von
Mises-Fisher clusters** at varying concentrations; edges come from
**Barabási–Albert preferential attachment** biased toward a node's own domain.
That yields a genuine power law — at 100k nodes: median degree 4, p99 34, max
655 — and mostly intra-domain dependencies with a few cross-domain bridges.
Uniform noise would let a renderer "pass" Phase 0 while being unable to cope
with the clumped, wildly-varying-density data Phase 2 produces.

**PageRank** (damping 0.85, power iteration to L1 < 1e-10) then drives four
things: node radius and brightness, LOD band assignment, which edges form the
ambient backbone, and which nodes are prominent enough to matter.

PageRank ranks *nodes*, so it cannot invent edges — those come from the
attachment process, and from deps.dev in Phase 1. What it decides is **which of
the edges are worth drawing**, which is what turns a hairball into a legible
structure. The verifier measures this: backbone endpoints average **1,638× the
mean node rank**.

---

## Exit criterion

| | Target | Where it's measured |
|---|---|---|
| Dropped frames | < 1% | benchmark panel |
| Worst frame | < 100ms | benchmark panel |
| Headroom | ≥ 2× at the target node count | benchmark panel |
| Hover accuracy | the node under the cursor, every time | reticle |
| Fly-to | frames the target smoothly, no snap | domain tabs |

### Why the gate is not "p95 ≤ 16.7ms"

It was, and that was wrong. `requestAnimationFrame` is vsync-locked: on a 60Hz
display the interval between callbacks is 16.67ms whether the renderer is nearly
idle or one particle from collapse. Gating on that interval measures the
*monitor*, not the scene — a perfectly healthy renderer scores p50 16.7 / p95
17.1 and "fails" a threshold it can never clear.

What "sustained 60fps" actually means is **no dropped frames**, so the benchmark
now:

1. **Calibrates** the display period from the median warmup interval (16.67ms at
   60Hz, 8.33 at 120Hz — it adapts to your monitor).
2. **Counts dropped frames** over a deterministic 6-second orbit. A frame is
   dropped when its interval exceeds 1.5× the period.
3. **Probes headroom** by rendering the scene N extra times per frame and finding
   the largest N that still holds the refresh rate.

Headroom is the number that matters, because vsync hides everything above the
line. Without it you cannot tell "comfortable" from "barely coping" — both report
60fps. **3× headroom at 100k is what predicts that 1M will hold.**

Test on a laptop integrated GPU, not just a discrete one.

---

## Layout

```
scripts/
  gen-world.ts      positions → graph → PageRank → tiles + graph.bin
  verify-world.ts   30 integrity checks over both artifacts
  preview-planet.ts CPU render of the old planet surface, no longer used
src/
  tile/format.ts    12 bytes per node — docs/ARCHITECTURE.md §2.6
  tile/progress.ts  counts bytes for the loading screen
  tile/gather.ts    draws each cluster together, so it stands apart
  graph/
    pagerank.ts     pure CSR power iteration, tested to known answers
    format.ts       graph.bin encode/decode, CSR neighbour queries
  globe/
    shaders.ts      point display + GPU-pick shaders
    arcShaders.ts   slerped ribbon arcs with moving arrowheads
    ArcLayer.tsx    fixed-capacity GPU-resident arc pool
    PointCloud.tsx  one THREE.Points per LOD band
    plates.ts       which region owns each patch of ground
    terrain.ts      draws the lands and the town lights once into cube maps
    Backdrop.tsx    the planet: ground, rifts, light and air
    Sky.tsx         the galaxy and the stars
    Rubble.tsx      rocks drifting round the planet
    Marker.tsx      the ring that lies on the ground under the cursor
    motion.ts       everything that eases, and where the globe sits on screen
    useMapNames.ts  names on the ground: regions, then clusters, then projects
    palette.ts      every colour in the scene, and what each land is made of
    usePicking.ts   1×1 scissored GPU pick pass, layer-isolated, 30Hz
    useAnchor.ts    projects the hovered node to screen space for the reticle
  camera/Rig.tsx    the single owner of the camera
  camera/zoom.ts    how the wheel, a pinch and the cursor change the height
  repo/names.ts     procedural repository names
  ui/Reticle.tsx    hover card
```

---

## The look

A broken world in deep space: twelve lands stitched together, each with its own
ground, with fire in the rifts between them. The controls over it are forged from
one dark material and separated only by light and shade. The rules are in
[the design record](../design-system/gitglobe/MASTER.md).

The lands follow the data. `plates.ts` gives every patch of ground to the region of
its nearest cluster, and `terrain.ts` draws the ground once into two
cube maps, because its noise is far too slow to run every frame. To change what a
land looks like, edit its entry in `LANDS` in `palette.ts`.

### Clusters

The pipeline divides the sphere into 400 neighbourhoods that touch on every side,
with projects spread almost evenly over all of them. `tile/gather.ts` pulls each one
in toward its centre as the tiles load, so they stand apart as towns. It rewrites
the tile's own angles, so dots, picking, lines and flights all agree.

From far off the towns are a picture, `bakeLights` in `terrain.ts`: two hundred
thousand separate dots at that size are noise, and they flicker. Closer in, the
picture fades out and the dots take over.

`npm run name:clusters` names each cluster after the topics its projects share, and
leaves the few with no clear theme unnamed. **Run it after every pipeline build**,
which resets the names. It reads `data/snapshot.jsonl.gz`.

### Keeping it from flickering

Four things made the picture flicker, and each is easy to bring back:

- **The near plane.** It moves with the camera (`useFraming`). Fixed at the 0.0001
  that zooming right in needs, depth errors at a distance were larger than the gap
  between the dots and the ground.
- **Dots under three pixels.** They blink as they cross the pixel grid. `MIN_PX` in
  `shaders.ts` keeps them at three and takes the difference out of their opacity.
- **Hover while the map moves.** Dots stream under a still cursor, so
  `usePicking.ts` marks nothing until the map slows down.
- **Two owners of the pixel ratio.** Only the `dpr` on the canvas in `App.tsx` sets
  it. A resized buffer starts blank, so `Scene.tsx` draws into it at once.

An older version baked a planet surface into a texture. `usePlanetTexture.ts`,
`planetShaders.ts`, `planetPalette.ts`, `lighting.ts`, `sun.ts` and
`npm run preview:planet` belong to it. Nothing on the site uses them now.

### Zooming

`camera/zoom.ts` has the maths and `Rig.tsx` applies it. The wheel does not go through
the control library, for three reasons that only show on a fast flick:

- **It eases the distance.** Near the ground that lurches. Here the logarithm of the
  height eases toward a goal, and the goal may run only a little ahead of the picture,
  so a flick becomes a glide.
- **It reads a trackpad pinch as a change of lens**, which nothing puts back.
- **It cannot zoom to the cursor and keep the globe centred.** `holdTurn` works out the
  turn that does. Do not replace it with a correction measured from the camera: that
  reads the frame before, and the globe spins.

Zooming out never turns the globe. A flight ignores wheel events left over from before
it, because a trackpad goes on sending them after the fingers lift.

## Idle rotation

The globe turns slowly while all of it is in view. Zoomed in, or with one region
chosen, it holds still, so nothing slides away from the cursor. Hovering or
selecting a project pauses it, "Turn the globe slowly" in Stats switches it off, and
reduced motion turns it off.

## Design decisions worth knowing before you edit

**The quantised angles ride in `position`.** three.js derives the draw count from
`geometry.attributes.position`, so the geometry must have one. Rather than pay
12 MB for a dummy Float32 xyz *alongside* the real data, `position` is a Uint16
attribute carrying `(thetaQ, phiQ, sizeQ)` — all three fit in 16 bits. 6 bytes
per node, nothing wasted.

**Arc geometry is computed entirely in the vertex shader.** Each vertex knows
only its two endpoints and its position along the arc; the shader slerps the
great circle, lifts it, and expands the ribbon toward the camera. The moving
arrowheads are therefore one uniform write per frame — hovering a hub with 600
neighbours costs the same as hovering a leaf.

**Arcs are two buffers, one shader.** `ambient` is static (the PageRank
backbone); `focus` is a 256-arc pool whose endpoints are rewritten on hover.
Neither ever reallocates geometry.

**Depth does the occlusion.** The core sphere is opaque and writes depth, so arcs
passing behind the globe are hidden correctly without any sorting.

**Picking is size-biased.** The pick shader offsets depth in proportion to node
size, so overlapping nodes resolve to the more significant one. Combined with
dropping hit padding from 5px to 2.5px, this is the fix for hover landing on a
neighbour instead of the node under the cursor.

**Names are procedural.** `#48213` reads as a dot; `vecstore-rs` reads as a
repository. A deterministic hash of the repo id against per-domain word lists —
zero bytes on the wire. Phase 1 deletes `repo/names.ts` entirely.

**Nothing allocates in `useFrame`.** Vectors are module-scope scratch.

**The camera has exactly one owner.** `globeCamera` in `camera/Rig.tsx`.
`flyToDirections` takes directions derived from real nodes — never a
caller-supplied coordinate. That is what will make
[ADR-006](../docs/ARCHITECTURE.md#adr-006-agent-camera-control-protocol) — the
agent emits repo ids, never lat/lon — enforceable in Phase 5 rather than merely
intended.

---

## Known gaps, to close before Phase 3

- **Tiles load whole, per band.** Phase 3 replaces this with per-S2-cell
  streaming, `AbortController` on cells that scroll away, and LRU eviction.
- **`sceneIndex.resolve` is a linear scan across bands.** Fine at 3; needs a real
  index once cells number in the hundreds.
- **No screen-space label collision.** Nebula labels arrive in Phase 3.
- **No keyboard path.** There must be a way to reach search → results → node
  detail without the canvas. Tracked for Phase 7; do not let it slip past that.
- **`graph.bin` is 4.4 MB and loads whole.** At 1M nodes it will need the same
  per-cell treatment as tiles.

---

## Troubleshooting

**"No tile manifest (HTTP 404)"** — run `npm run gen:world`.

**Layout version mismatch** — regenerate; tiles and graph must come from the
same run.

**Everything is one white blob** — node size scale is too high for your DPR.
Drag `node size` down; the default of 32 is calibrated for a 2.6-radius camera
at DPR 2.

**Hover highlights the wrong node** — the display and pick passes have drifted
apart. Both materials must get the same `uSizeScale` and `uRadius`, and
`uPixelRatio` must be 1 on the pick material (its target is 1×1, so point sizes
there are in CSS pixels).

**Arcs flicker or disappear at the limb** — expected near the horizon, where the
ribbon goes edge-on. If they vanish over the *front* of the globe, the core
sphere radius has crept above the arc lift.

**Black screen, no errors** — check the console for a shader compile failure.
Structs and early `return` in GLSL ES 1.00 are supported but some mobile drivers
are strict; the error text names the line.
