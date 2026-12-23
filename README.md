# GitGlobe 🌌

[![Live](https://img.shields.io/badge/Live-Open%20the%20map-ff9152?style=for-the-badge)](https://gitglobe.yamantakasingh.workers.dev)
![Version](https://img.shields.io/badge/Version-1.0.0-success?style=for-the-badge)
![Tech](https://img.shields.io/badge/WebGL-Three.js-black?style=for-the-badge&logo=three.js)
![Data](https://img.shields.io/badge/Nodes-198%2C731-blue?style=for-the-badge)

**A 3D interactive globe of the open-source universe.** 198,731 repositories placed on a sphere by what they *do*, not what they're called — navigable by dragging, pinching, and tapping, with search and per-domain filters that fly the camera there for you.

**Live site: [gitglobe.yamantakasingh.workers.dev](https://gitglobe.yamantakasingh.workers.dev)** · [all topics](https://gitglobe.yamantakasingh.workers.dev/topics/) · [about](https://gitglobe.yamantakasingh.workers.dev/about/)

Every repository carries a **measured global rank** — its position among all ~420M public repositories, from an empirically sampled star distribution rather than an assumed power law — and a **quality score** distilled from an LLM into a gradient-boosted regressor that is never shown a star count.

<div align="center">
  <a href="https://gitglobe.yamantakasingh.workers.dev"><img src="./design-system/gitglobe/assets/hero.jpg" alt="GitGlobe's first screen: the planet beside the words &quot;Find open-source projects near the ones you know&quot;" width="100%" /></a>
</div>

---

## Why this exists

Package discovery is still a text box and a ranked list. That format has three failure modes:

| Failure | What it costs you |
|---|---|
| **Keyword dependence** | A repo solving your exact problem is invisible if it uses different vocabulary. |
| **No sense of neighborhood** | You find one tool, never the eight alternatives sitting next to it. |
| **No sense of density** | You can't see that a niche is crowded (don't build there) or empty (opportunity). |

GitGlobe's premise: **capability is a continuous space, so render it as one.** Repositories that solve similar problems land in the same region of a sphere. Discovery becomes navigation.

---

## How it works

```mermaid
%%{init: {'theme':'base', 'themeVariables': {
  'primaryColor':'#0d1117',
  'primaryTextColor':'#c9d1d9',
  'primaryBorderColor':'#30363d',
  'lineColor':'#58a6ff',
  'secondaryColor':'#1f6feb',
  'tertiaryColor':'#238636'
}}}%%
flowchart TD
    Sources[/"GitHub / deps.dev / ecosyste.ms"/] --> Ingest
    
    Ingest["Ingest & Clean"] --> Embed
    Embed["Embed"] --> UMAP
    UMAP["Spherical UMAP"] --> Tile
    Tile["Tile & Quantize"] --> WebGL
    WebGL["WebGL Globe"]
    
    classDef step fill:#161b22,stroke:#30363d,stroke-width:2px,color:#c9d1d9,rx:8px,ry:8px
    classDef desc fill:none,stroke:none,color:#8b949e
    
    class Ingest,Embed,UMAP,Tile,WebGL step
    
    IngestDesc["README stripped of badges/boilerplate → capability text"]:::desc
    EmbedDesc["Vertex AI gemini-embedding-001 → 768-d, Matryoshka-truncated"]:::desc
    UMAPDesc["output_metric='haversine' → (lat, lon) directly on S²"]:::desc
    TileDesc["S2 cells → quantized binary tiles, served static"]:::desc
    WebGLDesc["one draw call per LOD band, GPU picking, arc overlays"]:::desc
    
    Ingest -.-> IngestDesc
    Embed -.-> EmbedDesc
    UMAP -.-> UMAPDesc
    Tile -.-> TileDesc
    WebGL -.-> WebGLDesc
```

Five ideas do the heavy lifting:

**1. Semantic proximity over tags.** Topic tags are sparse, inconsistent, and self-reported. Embedding the actual README — after stripping the badge soup — captures what a project *does*.

**2. Native spherical projection.** Most projects run UMAP into 3D and then normalize onto a sphere. That's wrong: it throws away the radial dimension after the algorithm has already spent it. GitGlobe uses UMAP's `output_metric="haversine"`, which optimizes the layout *on the sphere's surface* from the start. No distortion, no wasted dimension. See [ADR-002](docs/ARCHITECTURE.md#adr-002-spherical-projection-method).

**3. The camera never takes a raw coordinate from outside the renderer.** Search results and domain filters resolve to real point positions and hand `globeCamera` a set of directions to frame — never a caller-supplied lat/lon. That's the same contract an agent would need if one were wired up to fly the camera: it would emit repository IDs, not coordinates, so it structurally cannot hallucinate a position. See [ADR-006](docs/ARCHITECTURE.md#adr-006-agent-camera-control-protocol).

**4. Edges are demand-loaded.** 198k nodes carry 206,247 directed edges, and drawing them all is neither possible nor useful — it's a hairball. A low-density "backbone" web (a few hundred to two thousand ambient arcs, tuned down further on touch devices) hints at structure at rest; a node's full neighborhood only lights up once it's focused.

**5. The ranking model is blindfolded to popularity.** An LLM teacher rates a stratified sample of repositories against a six-dimension rubric; a gradient-boosted regressor written from scratch in NumPy distils those judgements to the whole corpus. Star and fork counts are stripped from both the teacher's prompt and the student's features, enforced by tests — without that, the model just relearns stars under a new name. A dimension is only stored if its held-out RMSE beats predicting the mean by more than sampling noise.

**6. Rank is measured, not modelled.** GitHub's search API reports exact counts, so walking a star ladder yields the empirical survival function over hundreds of millions of repositories. A repository's rank is its position among *all* public repositories, not among the ones this corpus happens to hold — which would flatter every result by orders of magnitude.

**7. Approachability is a first-class signal, not just a ranking input.** The same teacher rubric that scores quality also scores `onboarding_ease` and `learning_value` — how easy a project is to get into, not how good it is. The detail panel surfaces that directly (a "Beginner friendly" badge, license, last-push recency), and the "Beginner friendly" search filter keeps repos that are alive, licensed, unarchived, and score above the onboarding-ease bar.

---

## Stack

| Layer | Choice | Why |
|---|---|---|
| **Renderer** | three.js + React Three Fiber | Full shader control; a single draw call per LOD band for a 198k-point globe with custom glow. |
| **Camera** | `camera-controls` (yomotsu) | Promise-based `.setLookAt(..., enableTransition)` — purpose-built for scripted fly-to. |
| **Frontend** | React 19 + TypeScript + Vite + Zustand + TanStack Query | Fast HMR against a heavy WebGL scene; Zustand keeps camera state out of React's render path; Query owns the repo-detail and search fetches. |
| **Hosting** | Static files on Cloudflare, no server | Nothing has to stay running. GitHub Actions builds the files and publishes them. |
| **Search** | Keyword index, ranked in the browser | 1,024 small JSON files split by word. A query fetches only the files for the words typed. |
| **Repository details** | JSON files of 100 repositories | Built from one data snapshot, which GitHub Actions downloads from a release. |
| **Corpus build** | Postgres, Qdrant (local only) | Used by the offline pipeline. Production does not touch them. |
| **Layout embeddings** | Vertex AI `gemini-embedding-001` | Matryoshka-trained — truncating to 768-d costs ~0.26% quality for a quarter of the storage a 3072-d vector would need. Fixed once at ingest; the globe's coordinates are derived from these and must not move. |
| **Retrieval embeddings** | NVIDIA NIM `llama-nemotron-embed-1b-v2` | 2048-d, free tier, asymmetric `query`/`passage` encoding. Not used by the site today; kept for bringing back search by meaning. |
| **Reduction** | `umap-learn` (CPU) | `output_metric="haversine"` isn't exposed by every accelerated UMAP implementation, so this stays a portable CPU stage rather than something the ingest step has to import. |
| **Pipeline orchestration** | Prefect | A single `gitglobe <subcommand>` CLI (ingest, clean, embed, project, cluster, edges, rank, build) rather than one monolithic run. |
| **Tiles** | Static binary blobs | S2-binned, quantized, served alongside the web app — no separate tile server. |

Full library-by-library breakdown with versions and rationale: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md#library-reference).

> **Why there is no backend:** the first version ran FastAPI, Postgres, Qdrant and Redis on paid hosting. When that was switched off, search and repository details died with it. The site is now files only. The cost is search quality: keyword search scores recall@10 = 0.365 where the old hybrid search scored 0.472. The retired service is still in `api/` for reference.

---

## Key engineering challenges

This project pushes what a browser can render while holding a 60fps budget. A few of the non-trivial problems it had to solve:

- **Raw WebGL shader work.** Hundreds of thousands of points through a single `THREE.Points` draw call per LOD band required custom GLSL. Two examples from this codebase specifically: a GPU-picking pass that samples a small window around the pointer (not a single pixel) so a touch target isn't luck-of-the-pixel on a phone, and a sub-pixel fade that carries a point's below-one-pixel size into alpha instead of pinning it to 1px at full brightness — the pinned version is what made the whole field visibly twinkle as the globe rotated or zoomed.
- **Dynamic spherical geometry.** Dependency and similarity edges render as great-circle arcs across the sphere's surface, demand-loaded per focused node rather than drawn in bulk, to avoid the visual clutter of a hairball graph.
- **Vector space to spherical coordinates.** Bypassing the standard 3D-then-normalize UMAP distortion by using `output_metric="haversine"` to project embeddings natively onto the surface of a sphere ($S^2$).
- **A phone is not a small desktop.** The scene is fragment-bound, not geometry-bound, so the levers that matter on mobile are pixel ratio and translucent overdraw — not node count. Device tier now governs those two continuously (via a runtime fill-rate monitor) rather than dropping LOD bands, which used to make the visible corpus size swing between roughly 2%, 20%, and 100% of the data depending on whether a frame-time sample happened to land during tile upload or a backgrounded tab.

---

## Performance budget

These are the numbers the architecture is designed around. If a design choice breaks one, it's the wrong choice.

| Metric | Target | How |
|---|---|---|
| Points rendered | 1,000,000 (currently 198,731) | LOD bands, positions quantized to 2×`int16` lat/lon, xyz reconstructed in the vertex shader |
| Frame time | < 16.7 ms | One draw call per band, back-hemisphere culled in the vertex shader |
| Hover / tap pick | < 1 frame | GPU picking into a small render target, nearest-hit search within it |
| Ambient arcs on screen | ≤ 2,000 (≤ 800 on touch) | A low-density backbone at rest; a node's full neighborhood only on focus |

Scaling to the full 1,000,000-point target is open work — see Roadmap.

---

## Repository layout

```
GitGlobe/
├── pipeline/                       # Python — offline corpus build
│   └── src/gitglobe/
│       ├── ingest/                 # GitHub GraphQL, BigQuery (GH Archive), criticality
│       ├── clean/                  # README → capability text
│       ├── embed/                  # Vertex AI gemini-embedding-001, whitening
│       ├── project/                # UMAP (haversine) + clustering into domains
│       ├── graph/                  # co-occurrence, PageRank, community stability
│       ├── rank/                   # measured global percentile, criticality blend
│       ├── brain/                  # LLM teacher → GBM student quality score
│       ├── tiles/                  # S2 binning → quantized binary tiles + manifest
│       ├── checks/                 # neighbourhood sanity checks
│       ├── cli.py                  # `gitglobe <subcommand>` entry point
│       ├── flow.py                 # Prefect orchestration
│       ├── phase2.py               # embed → project → cluster → rank → build
│       ├── snapshot.py             # the one file the site is built from
│       ├── refresh.py              # daily recheck of the snapshot against GitHub
│       ├── db.py                   # Postgres access
│       └── settings.py             # configuration from the environment
├── api/                             # retired FastAPI backend, not deployed
│   └── src/gitglobe_api/
│       ├── main.py                 # /search, /repo/{id}, /graph/{id}
│       ├── seed_qdrant.py          # loads embeddings from Postgres into Qdrant
│       ├── embed.py                # embeds a search query
│       └── summarize.py            # one-sentence summary on demand
├── web/                             # React + React Three Fiber
│   └── src/
│       ├── globe/                  # renderer, shaders, LOD bands, GPU picking
│       ├── camera/                 # the one class allowed to touch the camera
│       ├── graph/                  # client-side pagerank/format helpers
│       ├── tile/                   # binary tile format, loader, load order
│       ├── loading/                # the loading screen: a ring around the planet
│       ├── search/                 # keyword index: builder, ranking, loader
│       ├── data/                   # downloads and repository details
│       ├── share/                  # project and topic addresses
│       ├── pages/                  # topic, about and 404 page templates
│       ├── repo/                   # name/identity resolution, scoring display
│       ├── perf/                   # device tier detection
│       ├── bench/                  # in-app frame-budget benchmark
│       ├── store/                  # Zustand: camera, selection, filters, tier
│       └── ui/                     # HUD, search, detail panel, tutorial
├── design-system/                  # the rules of the look
└── docs/
    ├── ARCHITECTURE.md             # system design + ADRs
    ├── IMPLEMENTATION_PLAN.md      # phased build plan, skills, libraries
    ├── RELATEDNESS.md              # how repositories are connected
    └── design/                     # design specs
```

`docker-compose.yml` for local Postgres/Qdrant/Redis lives in `pipeline/`, not a separate `infra/` directory.

---

## Quickstart

```bash
git clone https://github.com/yamantaka-singh/GitGlobe && cd GitGlobe

cd web && npm install

# The data snapshot is a release asset, not part of the repository.
gh release download data-snapshot --repo yamantaka-singh/GitGlobe --pattern snapshot.jsonl.gz --dir data
npm run build:data         # details + search index, into public/data
npm run dev
```

`npm run eval:search` scores search against the 30-query eval set, and fails if it drops below 0.35 or misses an exact name.

### Rebuilding the corpus

Only needed to change what is on the globe.

```bash
cd pipeline && docker compose up -d      # postgres + qdrant + redis
uv venv --python 3.12 && uv pip install -e ".[dev]"
# .env in this directory needs GITHUB_TOKEN, GCP credentials for Vertex AI,
# and DATABASE_URL — see settings.py for the full list, loaded via a small
# hand-rolled .env reader rather than python-dotenv.
uv run gitglobe ingest
uv run gitglobe embed      # layout vectors — costs money, Vertex AI billing
uv run gitglobe project    # UMAP, CPU, slow
uv run gitglobe cluster
uv run gitglobe edges
uv run gitglobe rank
uv run gitglobe build      # writes tiles + manifest for the web app
uv run gitglobe snapshot   # writes web/data/snapshot.jsonl.gz for the site
```

`gitglobe doctor` runs a full diagnostic (env, shard state, distribution, verdict) if a stage looks stuck; `gitglobe status` reports what's embedded, projected, and clustered so far.

---

## Deploying

`.github/workflows/site.yml` does the work, and nothing in it costs money: standard GitHub Actions runners are free for public repositories, and Cloudflare serves static files for free. Keep the repository public, because a private one has a monthly limit on Actions minutes.

**What is automatic**

- Every push to `main` builds, tests and deploys the site.
- Every day at 21:43 UTC, a small Cloudflare Worker (`web/starter/`) starts the **Site** workflow on `main`. GitHub's own schedule can run hours late, so it is only the spare: `.github/workflows/spare.yml` starts the refresh at 23:43 UTC or later, if none was published in the last 12 hours.
- In that run, `gitglobe refresh` asks GitHub about the seventh of the repositories that was checked longest ago, so each one is rechecked about once a week. It updates stars, last push, description, language, topics, license and archived state, and marks repositories that are gone. If the tests pass, the new snapshot is published to the `data-snapshot` release and the site is deployed. You can also start this by hand: run the **Site** workflow on `main`.
- The snapshot from before the last refresh stays in the release as `snapshot.prev.jsonl.gz`. The build uses it when the current one is missing or damaged.
- Once a week the job commits `.github/data-status.json`. GitHub turns off the spare schedule after 60 days without a commit, and this prevents that.
- When a daily or manual run on `main` fails, it opens a GitHub issue if the deploy job or the weekly commit job failed or was cancelled. Not every run that leaves the site undeployed opens one: a failed refresh or publish is tried again the next day, and opens an issue only once the snapshot is missing or more than 3 days old. There is never more than one of these issues open.

The site used to live at `gitglobe-yd-mj.vercel.app`. That address redirects to the live site: `web/vercel.json` says so, and Vercel applies it on every push to `main`.

The deploy is the last step, so a failure leaves the live site as it was. A manual run on another branch builds and tests the site without refreshing or deploying.

Runs go one at a time, so a push during a refresh deploys after the refresh ends. Only one run can wait: a newer one, daily or manual, replaces a waiting push run, which then shows as cancelled. A daily run deploys that push too, but only if its refresh succeeds. To deploy without a refresh, open the newest push run in the **Actions** tab and choose **Re-run all jobs**.

**Set up once**

1. Upload the first snapshot: `gh release create data-snapshot web/data/snapshot.jsonl.gz --repo yamantaka-singh/GitGlobe --title "Data snapshot" --notes "Read by the site build." --latest=false`
2. In Cloudflare, open **Workers & Pages** once and register the account's `workers.dev` subdomain. Without it the first deploy fails.
3. Under **Account API tokens**, create a token from the **Edit Cloudflare Workers** template, limited to this one account.
4. In the GitHub repository settings, under **Secrets and variables > Actions**, add the token as the secret `CLOUDFLARE_API_TOKEN` and your account ID as the variable `CLOUDFLARE_ACCOUNT_ID`.
5. In the repository settings, under **General > Features**, turn on **Issues**. They are off on a fork, and without them the job cannot report a problem.
6. In the **Actions** tab, enable workflows, which GitHub turns off for forks. Then select **Spare start** and, if it says the schedule is disabled, enable the workflow.
7. Run the **Site** workflow by hand on `main`. That run does the first refresh and deploy.
8. To have the refresh start on time, set up the starter. Without it the spare schedule does the job, only later.
   1. On GitHub, under **Settings > Developer settings > Personal access tokens > Fine-grained tokens**, create a token. Give it access to this repository only, and the one permission **Actions: Read and write**. Note the day it expires: nothing but the warning below tells you later. For another repository, change the name in `web/starter/start.ts` too.
   2. In `web/`, run `npm ci`, then `npm run deploy:starter`.
   3. Still in `web/`, run `npx wrangler secret put GITHUB_TOKEN --config starter/wrangler.jsonc` and paste the token when it asks.

The refresh uses the token GitHub gives each run, so there is no key to create or renew for it. Only the starter holds one. When that key runs out, the refresh starts late again and **Spare start** shows a warning: repeat steps 8.1 and 8.3. To read why a start failed, open the Worker `gitglobe-starter` in Cloudflare, under **Observability**.

If you protect `main`, let GitHub Actions push to it. Otherwise the weekly commit is refused: the site still deploys, but the run fails, an issue opens, and the spare schedule stops after 60 days without a commit.

**If the refresh is refused day after day**

The refresh stops, and changes nothing, when more than 2% of the repositories it asked about are newly missing or got no answer. One refusal usually means GitHub had a bad day, and the next run tries again. If it keeps happening:

1. Open the failed run in the **Actions** tab and read the log of **Refresh the snapshot**. It says how many are newly missing, how many got no answer, and names up to 10 of the missing ones.
2. If most got no answer, the fault is on GitHub's side. Wait, and do not raise the limit.
3. Open the named repositories on GitHub. Go on only if they are really gone, because accepting them drops their summaries and ratings for good.
4. Raise `MAX_LOST_PERCENT` in `pipeline/src/gitglobe/refresh.py` just above the share in the log, push to `main`, and run the **Site** workflow by hand.
5. When that run has succeeded, set `MAX_LOST_PERCENT` back to 2 and push.

**What never updates by itself**

- Which repositories are on the globe, and their names. New repositories are not added, and a renamed one keeps its old name, which GitHub redirects.
- Positions, point sizes, regions, connections, quality scores and global rank. They are part of the tiles.
- Summaries and beginner-friendly ratings, which are kept as they are.

To change those, follow [Rebuilding the corpus](#rebuilding-the-corpus) and commit the new tiles without pushing yet. Check in the **Actions** tab that no run is active or waiting, because a refresh would overwrite your upload. Then run `gh release upload data-snapshot web/data/snapshot.jsonl.gz --repo yamantaka-singh/GitGlobe --clobber` and push: the build refuses a snapshot that does not match the tiles.

---

## Data sources

| Source | Provides | Access | Notes |
|---|---|---|---|
| **GH Archive** | Event firehose since 2011 | Free, BigQuery | Star velocity and activity signals — better than raw star count |
| **GitHub GraphQL v4** | Metadata, README, topics | Token, 5k pts/hr | Use GraphQL not REST; one query fetches 100 repos with READMEs |
| **deps.dev (Open Source Insights)** | Cross-ecosystem dependency graph | Free, BigQuery + API | The source of truth for explicit edges — Google-maintained, covers npm/PyPI/Go/Maven/Cargo/NuGet |
| **ecosyste.ms** | Repo + package metadata, funding | Free REST | Excellent fallback and cross-registry reconciliation |
| **OSSF Criticality Score** | Project importance | Free dataset | Better node-size signal than stars alone |

Star count is a popularity proxy that heavily favours old repos. Node radius blends stars, recent activity, and criticality score — see [ADR-008](docs/ARCHITECTURE.md#adr-008-node-size-signal).

---

## Roadmap

- [x] Concept and spatial pipeline sketch
- [x] **Phase 0** — Render a synthetic point field at 60fps *(de-risks everything else)*
- [x] **Phase 1** — Ingest real repos, cleaned and enriched
- [x] **Phase 2** — Embed + spherical UMAP + S2 tiling
- [x] **Phase 3** — Real data on the globe, hover/tap, GPU picking, mobile input tuning
- [x] **Phase 4** — Hybrid search: dense (NVIDIA) + lexical (Postgres FTS) + exact-name arms, fused by weighted RRF with a star-count re-rank on the dense candidates. Measured recall@10 = 0.472 on a 30-query eval set (`api/tests/eval_search.py`), against a corpus ceiling of 0.709 — the gap is repos missing from the corpus, not retrieval quality. **Retired with the backend**; the static keyword search that replaced it scores 0.365.
- [ ] **Phase 5** — Wire an agent to the existing ID-based camera-control API; nothing calls it yet
- [x] **Phase 6** — Dependency and semantic arcs (directional, demand-loaded backbone web)
- [x] **Phase 6.5** — Approachability signals surfaced end-to-end: a "Beginner friendly" search filter, plus badges and README summaries in the detail panel. On-demand summaries for unrated repos were retired with the backend
- [ ] **Phase 7** — Scale to 1,000,000 points and add nebula labels. Projects and topics have addresses of their own; a camera view has none

Detailed tasks and exit criteria per phase: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

---

## Honest limitations

Worth stating up front, because they shape the product.

- **A sphere's surface is two-dimensional.** Projecting a high-dimensional capability space onto it loses real structure. Some repos will land near neighbours they have little to do with. The globe is a navigational metaphor with strong local fidelity, not a faithful map — treat cluster membership as a hint, not a claim.
- **UMAP is not incremental.** A new repository can't be placed without fitting the whole layout again, so none are added between rebuilds, and a rebuild moves the ones already there. A shared address names a project or a topic, not a position, so it does not depend on them.
- **README quality is uneven.** Many repos have a title and a badge. Those embed poorly and cluster in a low-signal blob. Filtering on a minimum cleaned-README length is a quality lever, not a bug.
- **Popularity bias is real.** Any star-derived size or ranking amplifies the already-visible. The criticality-score blend mitigates it; it does not remove it.
- **Search recall is 0.365@10, not the 0.7 target.** Search matches words, not meaning. The corpus ceiling is 0.709 — 34 of 117 eval-set repos aren't in the corpus at all — so 0.7 isn't reachable without ingesting more of them.

---

## Documentation

- [Architecture & ADRs](docs/ARCHITECTURE.md) — components, data model, tile format, projection math, agent protocol, cost model
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md) — phases, skills matrix, AI-assisted workflow, library reference

## License

MIT — see [LICENSE](LICENSE).
