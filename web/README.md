# GitGlobe web app

The site: the globe of 198,731 repositories, its first screen, search, and a few
plain pages, all served as static files.

It began as Phase 0, which asked one question: **can a browser draw a hundred
thousand — then a million — repositories on a sphere at 60fps, with a live
connection web, accurate hover-picking, and a smooth camera?** The benchmark below
still measures that. If the answer is no, we switch renderers
([ADR-001](../docs/ARCHITECTURE.md#adr-001-renderer--threejs-vs-deckgl)) with the
entire data layer untouched.

---

## Run it

```bash
cd web
npm install
npm run dev
```

The tiles of the real map are in git, so this opens it. Search and project details
read `public/data`, which `npm run build:data` makes from the data snapshot. The
[root README](../README.md#quickstart) says how to get that.

Open the map, drag to turn it, and scroll to zoom. **Rest the cursor on a project**
to see what it is and light up its connections; **click** to pin it.

Open **Stats** in the menu and press **Run speed test**. That is the exit criterion,
measured rather than eyeballed. It is there with `npm run dev` only: visitors see how
much is on the map, and the switch for the turning globe.

### The stress run — this is the one that matters

```bash
npm run gen:world:stress    # 1,000,000 nodes
```

100k is the comfortable default for iterating on the look. **1M is the number
Phase 0 exists to prove.** A renderer that holds 60fps at 100k and collapses at
1M has not passed.

Both `gen:world` commands, and `npm run setup`, write a synthetic world over
`public/tiles`, which holds the real map. `git checkout -- public/tiles` brings the
real one back.

---

## What the world generator produces

The real tiles come from the pipeline, which adds `names-N.json` and `meta-N.json`
(scores). `npm run gen:world` makes a synthetic world in the same format, to test
the renderer with.

```
public/tiles/
  manifest.json   layout version, bands, domains, cluster centres, graph stats
  band-0.bin      top 2% by PageRank      — always loaded
  band-1.bin      next 18%
  band-2.bin      the remaining 80%
  graph.bin       PageRank + CSR adjacency + the ambient backbone
```

Nothing in the synthetic world is uniform noise, deliberately. Positions come from **von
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
| Fly-to | frames the target smoothly, no snap | region buttons in the menu |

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
60fps. **Aim for 2× or more at the node count you want to ship.**

Test on a laptop integrated GPU, not just a discrete one.

---

## How the site loads

**What the map opens with** is decided in `src/tile/order.ts`: the manifest and the
first two bands of dots, about 40,000 projects ranked by PageRank, with stars to
break ties. A low-tier device takes the first band only. A build asks for these
files along with the script (`vite.config.ts`).

The rest follows once the map can open: the names for those dots, then the other
names and the smaller dots, then the connections, then the scores. An address that
names a project makes the opening wait for names too. If the project is not among
the first ones, the opening also waits for the other dots and every name.

**Retry.** `src/data/download.ts` fetches the manifest, the tiles, the names, the
scores and the graph. It asks for a file up to three times, waiting 0.5 and then
1 second. It drops an attempt when nothing has arrived, for any download, in 8
seconds. A status such as 404 is not asked for again. If a file that the map opens
with does not come, the first screen says so and offers **Try again**. A later
failure leaves the map in place. Search and project details use a plain `fetch`
(`src/data/fetch.ts`), with no retry.

**Packed tiles.** The host does not compress `.bin` files, so `npm run build` runs
`scripts/pack-tiles.ts`, which writes a gzip copy beside each one in `dist/tiles`.
The built site asks for the `.gz` first and unpacks it itself. It takes the plain
file if the copy is missing or damaged, or the browser cannot unpack. `npm run dev`
has no copies and uses the plain files.

**The start does without the map.** Making the planet keeps a phone's graphics chip busy
for seconds, and nothing moves well beside that. Safari lets a page draw only 30 pictures a
second while the computer saves power. So everything up to the first screen is a word and
a few pictures of the real planet, and the browser itself moves them:

1. GLOBE stands in `index.html` and lights up (`src/loading/light.ts`).
2. `src/loading/show.ts` hands every move to the browser in one go: the O flickers, shakes,
   falls in on itself and bursts, and the planet comes forward. The code of the map loads
   meanwhile.
3. When the picture of the planet stands, the map is made under it (`src/Page.tsx`). Not
   earlier: in Safari, a page that is busy loses the flicker and stops the burst.
4. Once the map is made and calm, the picture fades. Both lie in the same place:
   `firstScreen` in `src/globe/opening.ts` and `.poster__planet` in `index.html`.

**Making the map** must not hold up the page, or the next one after a refresh. The graphics
chip works off a queue, and a phone cannot drop what is in it. So `src/globe/making.ts`
hands the work over in bites and waits for each, and has the shader programs made in the
background. Nothing is drawn before all of it is done. Someone who comes back gets the map
half a second after the first screen, or at once if they ask for it. Whoever refreshes
sooner than that has started nothing.

**Tiles are kept.** The page asks for a tile with the version of all tiles in the address
(`src/tile/files.ts`, set by `vite.config.ts`), and `public/_headers` lets the browser keep
it for a day. A refresh asks the server for none of them. New tiles get a new version by
themselves. A day and not for good: the server does not look at the version, so in the middle
of a deploy it can answer with a tile of the one before.

Whoever presses **Open the map** before the map is there waits on the first screen, and
the map then opens by itself.

**Again.** A browser sees the burst once. `src/loading/seen.ts` keeps a note in
`localStorage`, and a one-line script in the head of the page reads it before the first
paint. Then the first screen is there at once. A hard refresh plays the burst again. No
browser tells the page of one, so the page looks for the keys: Cmd+Shift+R, in Safari
Cmd+Option+R, elsewhere Ctrl+Shift+R or Ctrl+F5. From a menu it goes unseen, and there a
private window shows the burst. `public/_headers` allows that one script by its
fingerprint. If you change it, a test tells you the new one.

**The pictures** in `src/loading/pictures/` come out of the real scene, through
`scripts/take-poster.mjs`. Take them again when the planet, the sky or the tiles change.

**Measured** on slowed devices in December 2026, as time until the button of the first
screen. The map itself is there 1 to 3 seconds later.

| Device | First visit | Again |
|---|---|---|
| Laptop | 4.4 s | 0.1 s |
| Phone on 4 Mbit/s | 5.0 s | 0.2 s |
| Phone on 1.6 Mbit/s | 7.1 s | 0.2 s |

The first visit includes 3 seconds of the word and the burst.

---

## Addresses

`/?project=owner/name` names a project and `/?topic=slug` a topic (`src/share/`).
`followAddress.ts` keeps the address bar and the map on the same place, also with
the browser's back button. An address that names a place goes past the first screen,
straight to the map. The project panel has a button that copies the link.

Anyone can write an address, so its value is only compared with known names. A
topic's slug comes from its cluster's name, so renaming the clusters can change it.

---

## Generated pages

`npm run build` ends with `scripts/build-pages.ts`. It writes into `dist/` a page for
each named topic, the topic index, the about page, `404.html`, `sitemap.xml`,
`robots.txt` and `llms.txt`, from the templates in `src/pages/`. It reads the tiles
and the project details, so run `npm run build:data` first. The pages need no
JavaScript. Their pictures, in `public/pictures/`, are photographs of the map: two
sides of the first screen, and a globe for each region with only its land lit. Take
new ones when the look of the planet or the order of the regions changes.
`src/pages/escape.ts` stands between the text of project owners and the pages.

The topic pages, the about page and the 404 page exist only in a build, so
`npm run dev` answers their addresses with the map.

**`SITE_URL`** in `src/pages/site.ts` is the address of the live site. Canonical
links, link previews, the sitemap, `robots.txt`, `llms.txt` and `index.html` all
take it from there. Change it when the site moves.

---

## Headers and missing files

`public/_headers` sets the content security policy and the other security headers,
and lets browsers keep `/assets/*` for a year. A header set by two matching rules is
sent with both values joined, so do not repeat one. A new outside source, such as a
font or an API, has to be added to the policy.

**Counting visits.** Cloudflare Web Analytics counts the page views, with the settings in
`src/pages/counter.ts`. The generated pages load its script last. The map does so when it
stands and is calm (`src/loading/count.ts`), so nothing waits for it, and whoever leaves
before that is not counted. The about page says what it learns: change both together.

`wrangler.jsonc` serves `dist/` as static files, with no Worker code. The Worker in
`starter/` is a separate one that no visitor reaches: it starts the daily refresh.

A missing file answers 404 with `404.html`. Keep it that way: answering with
`index.html` would hand the search code a web page where it expects data.

---

## Layout

```
public/             served as it is: the tiles, pictures, _headers
  data/             details and search index, made by build:data, not in git
scripts/
  gen-world.ts      positions → graph → PageRank → tiles + graph.bin
  verify-world.ts   30 integrity checks over both artifacts
  name-clusters.ts  names the clusters after their projects' topics
  build-data.ts     snapshot → public/data
  eval-search.ts    scores search against the eval set
  pack-tiles.ts     gzip copies of the .bin files, in dist
  build-pages.ts    the pages and files listed under Generated pages
  gen-tiles.ts      replaced by gen-world.ts; only says so
  verify-tiles.ts   replaced by verify-world.ts; only says so
starter/            a Worker of its own that starts the daily refresh on time
  worker.ts         wakes at the time in wrangler.jsonc
  start.ts          asks GitHub to run the Site workflow
src/                tests sit beside what they test
  main.tsx, Page.tsx  the entry: the loading screen, the first screen, and the map behind both
  App.tsx           the map: the canvas and the interface, in a file of its own
  index.css         colours, type and layout of the interface
  people.ts         who made GitGlobe
  loading/
    LoadingScreen.tsx  lights GLOBE, starts the show, and puts the map in the picture's place
    show.ts         all moves from the lit word to the first screen, and when
    poster.ts       gets at the pictures of the planet, which stand in index.html
    seen.ts         whether this browser has seen the burst
    word.ts         gets at the word, which stands in index.html
    light.ts        lights the letters in order, and flickers the O
    buildUp.ts      the O before it bursts: it shakes, cracks and falls in on itself
    burst.ts        the burst of the O: splinters, dust and streaks, all of it uneven
    flight.ts       the way of a letter into the sky
    time.ts         says when it is time to make the map
    watch.ts        has the map made, and says when it can be shown
  tile/
    format.ts       12 bytes per node — docs/ARCHITECTURE.md §2.6
    order.ts        what is downloaded, and when
    files.ts        the address of a tile, with the version of the tiles
    loader.ts       fetches bands, names and scores
    progress.ts     counts bytes for the loading screen
    gather.ts       draws each cluster together, so it stands apart
  data/
    download.ts     retry, and unpacking of .gz copies
    steps.ts        later work in short pieces, so the map does not stutter
    fetch.ts        loads the files under public/data
    repos.ts        project details, 100 to a file
    row.ts          checks snapshot rows
    activity.ts     dates and "Active"
    cluster-names.ts  picks a cluster's name from topics
  share/
    address.ts      reads and writes addresses
    followAddress.ts  keeps the address bar and the map together
  pages/
    topicPage.ts, topicIndex.ts, about.ts, notFound.ts  one kind of page each
    template.ts     the frame of every page: head, bar, footer
    style.ts        the look of every page
    pictures.ts     the planet and the lands, from public/pictures
    rift.ts         the burning rift, drawn for CSS
    dates.ts        says when projects were checked
    crawlers.ts     sitemap, robots.txt, llms.txt
    escape.ts       makes owners' text safe
    world.ts        types of what the pages are made from
    site.ts         SITE_URL and the site's name
  graph/
    pagerank.ts     pure CSR power iteration, tested to known answers
    format.ts       graph.bin encode/decode, CSR neighbour queries
    loader.ts       fetches graph.bin
    links.ts        a project's links, strongest first
  globe/
    Scene.tsx       loads the map and puts the scene together
    shaders.ts      point display + GPU-pick shaders
    arcShaders.ts   slerped ribbon arcs
    ArcLayer.tsx    fixed-capacity GPU-resident arc pool
    PointCloud.tsx  one THREE.Points per LOD band
    making.ts       hands the work of the start to the graphics chip, in bites
    plates.ts       which region owns each patch of ground
    terrain.ts      draws the lands and the town lights once into cube maps
    Backdrop.tsx    the planet: ground, rifts, light and air
    Sky.tsx         the galaxy and the stars
    Rubble.tsx      rocks drifting round the planet
    Marker.tsx      the ring that lies on the ground under the cursor
    motion.ts       everything that eases, and where the globe sits on screen
    opening.ts      the move from the first screen to the map
    useMapNames.ts  names on the ground: regions, then clusters, then projects
    palette.ts      every colour in the scene, and what each land is made of
    seeded.ts       random numbers that are the same on every visit
    layers.ts       keeps the pick pass to the dots
    usePicking.ts   1×1 scissored GPU pick pass, layer-isolated, 30Hz
    useAnchor.ts    projects the hovered node to screen space for the reticle
  camera/
    Rig.tsx         the single owner of the camera
    zoom.ts         how the wheel, a pinch and the cursor change the height
    fly.ts          flies to a place the short way round
    goTo.ts         every "take me there" on the map
    *.check.mjs     checks of turning speed and spin
  search/
    tokenize.ts     words, the same at build and at query time
    postings.ts     the format of the index
    build.ts        builds the index
    search.ts       ranks the results
    client.ts       loads the index in the browser
  repo/
    names.ts        real names, or made-up ones in a synthetic world
    clusters.ts     a cluster's name, if it has one
    slug.ts         a topic's name as it appears in an address
    describe.ts     what to say about a project without a summary
    scores.ts       rank and quality for the project panel
  ui/
    FirstScreen.tsx  the first screen, over the picture and then over the map
    Hud.tsx         search field and menu
    Stats.tsx       how much is on the map
    SearchBox.tsx   search
    RepoDetailPanel.tsx  the open project
    Reticle.tsx     hover card
    Tutorial.tsx    first-run walkthrough
    CopyLink.tsx, CloseButton.tsx, num.ts  small parts
  store/useGlobeStore.ts  shared state
  perf/useDeviceTier.ts   what this device can draw
  bench/            the speed test, for `npm run dev`
```

`globe/` also holds `*.check.mjs` checks of picking and of the fade of dots.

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
chosen, it holds still, so nothing slides away from the cursor. While the
map loads it stands still too. Hovering or selecting a project pauses it, "Turn the
globe slowly" in Stats switches it off, and reduced motion turns it off.

## Design decisions worth knowing before you edit

**The quantised angles ride in `position`.** three.js derives the draw count from
`geometry.attributes.position`, so the geometry must have one. Rather than pay
12 MB for a dummy Float32 xyz *alongside* the real data, `position` is a Uint16
attribute carrying `(thetaQ, phiQ, sizeQ)` — all three fit in 16 bits. 6 bytes
per node, nothing wasted.

**Arc geometry is computed entirely in the vertex shader.** Each vertex knows
only its two endpoints and its position along the arc; the shader slerps the
great circle, lifts it, and expands the ribbon toward the camera. The processor
has nothing to do per frame, however many lines there are.

**Arcs are one buffer.** It is a small pool whose endpoints are rewritten on hover, and
it never reallocates geometry. `graph.bin` also holds the strongest links of all, its
`ambient` part, which the map no longer draws.

**Depth does the occlusion.** The core sphere is opaque and writes depth, so arcs
passing behind the globe are hidden correctly without any sorting.

**Picking is size-biased.** The pick shader offsets depth in proportion to node
size, so overlapping nodes resolve to the more significant one. Combined with
a small hit padding (4px extra, 6px at least), this is the fix for hover landing on a
neighbour instead of the node under the cursor.

**Names come with the tiles.** `names-N.json` holds one name per point, band by
band. Only a synthetic world has none, and then `repo/names.ts` makes them up from a
hash of the repo id.

**Nothing allocates in `useFrame`.** Vectors are module-scope scratch.

**The camera has exactly one owner.** `globeCamera` in `camera/Rig.tsx`.
`flyToDirections` takes directions derived from real nodes — never a
caller-supplied coordinate. That is what will make
[ADR-006](../docs/ARCHITECTURE.md#adr-006-agent-camera-control-protocol) — the
agent emits repo ids, never lat/lon — enforceable in Phase 5 rather than merely
intended.

---

## Known gaps

- **Tiles load whole, per band.** A later step replaces this with per-S2-cell
  streaming, `AbortController` on cells that scroll away, and LRU eviction.
- **`sceneIndex.resolve` is a linear scan across bands.** Fine at 3; needs a real
  index once cells number in the hundreds.
- **`graph.bin` is 4.1 MB and loads whole**, after the map has opened. At 1M nodes it will need the same
  per-cell treatment as tiles.

---

## Troubleshooting

**"No tile manifest (HTTP 404)"** — `public/tiles` is in git, so restore it with
`git checkout -- public/tiles`.

**Layout version mismatch** — regenerate; tiles and graph must come from the
same run.

**Dots run together** — turn `DOT_SCALE` down in `globe/PointCloud.tsx`.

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
