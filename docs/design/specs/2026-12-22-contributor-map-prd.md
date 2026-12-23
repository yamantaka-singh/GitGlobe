---
title: "GitGlobe contributor map"
template: prd
label: "Initiative PRD"
version: 1.5.0
status: draft
created: "2026-12-22"
updated: "2026-12-22"
---

# GitGlobe contributor map

Items marked *(proposed)* are not yet confirmed by the owner.

## Table of Contents

- [Problem and users](#problem-and-users)
- [OKRs](#okrs)
- [Scope and non-goals](#scope-and-non-goals)
- [Invariants](#invariants)
- [Where the work runs](#where-the-work-runs)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Journeys](#journeys)
- [Capabilities Matrix](#capabilities-matrix)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)

## Problem and users

A developer who wants to contribute to open source has no good way to find a project. Label searches on GitHub return a flat list. Many results are dead projects, issues somebody already took, or repositories that never merge outside work.

GitGlobe will show which projects want help now, placed next to projects that do similar things. A visitor who knows one tool can look around it and find a neighbour that needs a hand.

**Who it serves:** a developer looking for a first or next open-source contribution.

**Who it does not serve:** maintainers managing their issues, and people comparing libraries to install.

**Why now:** the Railway backend is off, so search and repository details are dead. The site has to be rebuilt in any case.

### How many repositories want help

Measured on 2026-12-22 from a random sample of 2,000 repositories in the local corpus of 217,661. GitHub resolved 1,990 of them.

| Test | Share | Estimated repositories |
|---|---|---|
| Has an open issue with a help label | 13.2% ± 1.5% | 28,700 |
| Also pushed to in the last 90 days | 7.4% ± 1.2% | 16,200 |
| Also merged a pull request in the last 90 days | 6.5% ± 1.1% | 14,100 |
| Also has a labelled issue with no assignee | 5.8% ± 1.0% | 12,600 |
| Also had that issue updated in the last 180 days | 2.4% ± 0.7% | 5,100 |

About half of the repositories with a help label are not active. A label alone is therefore a poor signal, and the filter must also check activity.

The assignee and update checks read only the five most recently updated labelled issues per repository, so the last two rows are slight undercounts.

## OKRs

All bands are *(proposed)*.

**Objective 1: a visitor finds a project they can help.**

| ID | Measure | Today | Passable | Good | Excellent | How it is measured | Epics |
|---|---|---|---|---|---|---|---|
| OKR-1 | **Listing accuracy:** share of 50 random listed issues still open and unassigned | No listings | 85% | 95% | 99% | The weekly job checks them against GitHub | E02 |
| OKR-2 | **First issue found:** first-time testers who open a suitable issue within three minutes | Not possible | 3 of 5 | 4 of 5 | 5 of 5 | Five people try it, after E02 and again after E04 | E02, E04 |
| OKR-3 | **Search recall@10** on the 30-query eval set | 0 (was 0.472) | 0.40 | 0.47 | 0.60 | Eval script runs in Actions before each search change | E01, E03 |

**Objective 2: the site runs without its owners.**

| ID | Measure | Today | Passable | Good | Excellent | How it is measured | Epics |
|---|---|---|---|---|---|---|---|
| OKR-4 | **Manual fixes** needed to keep it working | Broken | 2 in 90 days | 0 in 90 days | 0 in 365 days | Count of hand-made repair commits | E01, E02, E05 |

Counter-metric for OKR-1: the number of listed repositories. Accuracy must not be reached by listing almost nothing. The floor is 5,000 repositories.

## Scope and non-goals

**In now**

- Static hosting on Cloudflare, with no Worker code.
- GitHub Actions jobs that do all heavy computing ahead of time.
- A "wants help" view that lights matching repositories and dims the rest.
- Open issues listed in the detail panel, each linking to GitHub.
- Search by keyword, then by meaning.
- A redesign that removes the generic AI look.

**Later**

- Placing newly found repositories on the globe, once the daily refresh has run for a month.

**Never**

- A paid Worker plan, or any feature that needs one.
- User accounts or GitHub sign-in.
- Posting, commenting or claiming issues for a visitor.
- A chat agent that flies the camera.

| Existing product | Decision |
|---|---|
| Globe, repository positions, domains, dependency arcs | Stay as they are |
| Railway, Postgres, Qdrant, Redis, Vercel | Removed from production |
| AI summaries generated on click | Removed. The 6,032 existing summaries stay |
| "Beginner friendly" score | Kept, and combined with the "wants help" view |

## Invariants

- **INV-1 — No bill:** The production system shall run within free tiers with no payment card attached.
- **INV-2 — No live computing:** The production system shall not depend on a database, server or Worker code.
- **INV-3 — Stale, not broken:** IF a job fails, THEN the site shall keep serving the last good data.
- **INV-4 — Dated data:** The site shall show the date of the contributor data it displays.
- **INV-5 — Maintainers decide:** The site shall not say a repository wants help unless its maintainers labelled an open issue that way.
- **INV-6 — Fixed positions:** A refresh shall not move a repository that is already on the globe.
- **INV-7 — Static answers:** The site shall answer every visitor action from static files and the visitor's own browser.
- **INV-8 — Jobs publish only:** GitHub Actions shall not handle a visitor's request.

## Where the work runs

The rule: compute once in GitHub Actions, publish files, and let the browser do the small remainder.

| Work | Runs in | Why |
|---|---|---|
| Fetch issues and activity | Actions, daily | Free on public repositories, and mostly waiting on the network |
| Decide who "wants help" | Actions, daily | One pass over the snapshot |
| Build detail files and search files | Actions, daily | Splitting 195,658 repositories into words took 7 seconds on a laptop |
| Compute vectors and nearest neighbours | Actions, monthly | The heaviest step. A job has 4 CPUs, 16 GB of memory and 6 hours |
| Serve files | Cloudflare static assets | Free and unlimited, and does not count as Worker use |
| Rank search results | Visitor's browser | Reads only the small files for the typed words |
| Draw the globe | Visitor's browser | Already works this way |

### Why no Worker

The free plan gives a Worker 10 ms of CPU per request and 100,000 requests a day. More needs the paid plan. Files served without Worker code have neither limit.

void.cloud does not change this. It deploys to the same Cloudflare Workers platform. For a fully static site, its documentation says custom header rules need a small Worker on every request. Cloudflare's own `_headers` file does not. E01 therefore deploys to Cloudflare directly.

### Scheduled jobs

| Job | When | Does | If it fails |
|---|---|---|---|
| Refresh | Daily, away from the top of the hour | Checks every "wants help" repository and one seventh of the rest, builds, tests, deploys | Yesterday's site stays up |
| Audit | Weekly | Measures OKR-1, commits a small status file | Opens a GitHub issue |
| Grow | Monthly, from E05 | Finds new repositories, computes vectors, places them | The globe stays as it was |

The daily refresh makes about 840 requests. The sample ran 40 requests in 50 seconds, so the fetch should take about 18 minutes. It stays under the hourly limit of 1,000 points.

### Which scheduler

| Option | Verdict |
|---|---|
| GitHub Actions schedule | **Chosen**, since 2026-12-23 as the spare. Free, runs heavy work, and needs no extra account |
| Other outside cron services | **Not needed.** They can start a job but not run it, and they must hold a GitHub token |
| Cloudflare Cron Triggers | **Rejected** for the work itself: the free plan gives 10 ms of CPU per run. **Chosen** on 2026-12-23 to start it |

GitHub turns off schedules after 60 days without repository activity. The weekly status commit provides that activity without a personal token.

**Amended on 2026-12-23.** GitHub started the first scheduled refresh four hours late. A small Worker, `web/starter/`, now starts the job on time. It only sends one request to GitHub, for which 10 ms of CPU is enough, and the work still runs in Actions. INV-2 holds: the site does not call the Worker, and when it fails, the GitHub schedule starts the job later the same night. The price is one GitHub key that has to be renewed. It can start workflows in this repository and cannot change code.

## Shared nouns and seams

| Noun | What it is | Where its record lives |
|---|---|---|
| Repository | One project on the globe, identified by `owner/name` | Data snapshot |
| Position | Its fixed place on the sphere | Tile files |
| Contributor signal | Labelled open issues, last push, last merge, date checked | Data snapshot |
| Wants help | A repository with a labelled, unassigned open issue, a push and a merged pull request, both within 90 days | Computed daily |
| Data snapshot | The full dataset the jobs read, replacing Postgres | Release asset on GitHub *(proposed)* |
| Site build | Tiles, detail files and search files | Cloudflare static assets |
| Status file | Date, listed count and accuracy from the last audit | The repository |

```mermaid
flowchart LR
    GH[GitHub API] -->|issues, activity| Jobs[GitHub Actions jobs]
    Snap[(Data snapshot)] <--> Jobs
    Jobs -->|site build, only if checks pass| CF[Cloudflare static files]
    CF -->|tiles, details, search files| Browser[Visitor's browser]
    Browser -->|opens issue| GH
```

| Outside system | What crosses | Limit that matters |
|---|---|---|
| GitHub GraphQL API | Repository activity and issues | 1,000 points an hour in Actions. The sample query cost 1 point per 50 repositories |
| GitHub Actions | Scheduled jobs | 6 hours per job. Schedules can run late, and start disabled on forks |
| GitHub releases | Data snapshot | 2 GiB per file |
| Cloudflare | Site build | 20,000 files, 25 MiB per file. One deploy token, stored as an Actions secret |

## Journeys

**UJ-1: Asha finds a first contribution.** Asha uses pytest and wants to contribute to something near it.

1. She searches for "pytest", and the globe flies there (E01).
2. She turns on "Wants help". Most of the globe dims, and nearby active projects stay lit (E02).
3. She picks one and reads what it does and which issues are open (E02).
4. She opens an issue on GitHub (E02).

**UJ-2: Ravi knows the topic, not the project.** Ravi types "parse PDF tables in Rust". Results match the meaning of his words (E03), and he continues from step 2 above.

**UJ-3: nobody is watching.** GitHub is down during a refresh. The job stops, the site keeps yesterday's data and its date, and the next run recovers (E02).

## Capabilities Matrix

| ID | Capability | Owning Epics | OKRs Moved |
|---|---|---|---|
| CAP-1 | Browse the globe and repository details with no backend | E01 | OKR-4 |
| CAP-2 | Find a repository by name or keyword | E01 | OKR-3 |
| CAP-3 | See which projects want help now | E02 | OKR-1, OKR-2 |
| CAP-4 | Refresh data without a person | E02, E05 | OKR-1, OKR-4 |
| CAP-5 | Find a repository by meaning | E03 | OKR-3 |
| CAP-6 | Understand the site's purpose at first sight | E04 | OKR-2 |

## Epic map

Start with E01. The site is broken today, and every other epic needs its data snapshot and deploy path.

### E01: The site works again

Owns CAP-1 and CAP-2. Delivers the globe, details and keyword search from static files, built and deployed by Actions.
**Check:** with Railway off, a visitor on `workers.dev` can search "react", open it, and see its details. The deployment contains no Worker code.
Moves OKR-3 and OKR-4. Needs nothing.

Saved for this epic:

- 3,073 repositories on the globe are missing from the local database and must be fetched again.
- Dependency lists can come from `graph.bin`, which the browser already loads.
- A keyword prototype with no model scored 0.30 ± 0.11 on held-out queries and 0.35 with its best settings. It put all six exact names first.

### E02: Wants help

Owns CAP-3 and part of CAP-4. Delivers the daily refresh, the weekly audit, the "Wants help" view and issue links.
**Check:** 50 random listed issues meet the OKR-1 Passable band seven days after launch.
Moves OKR-1, OKR-2 and OKR-4. Needs E01.

Saved for this epic:

- The refresh opens a GitHub issue after three failed days in a row.
- It refuses to publish when the number of listed repositories falls sharply.
- Enable the schedule by hand once, because the repository is a fork.

### E03: Search by meaning

Owns CAP-5. Improves search with no Worker. Two methods compete on the eval set.
**Check:** the 30-query eval set reaches the OKR-3 Passable band.
Moves OKR-3. Needs E01.

Saved for this epic:

- Method A: Actions adds related words from each repository's nearest neighbours to the search files. The browser downloads no model. Try this first.
- Method B: the browser runs a small embedding model, loaded only when a visitor searches.
- 184,496 vectors survive in the backup and can supply the neighbours for method A.
- If neither method reaches 0.40, keyword search stays. A Worker is not the fallback.
- The eval set is small and marks some good answers wrong. Extend it before trusting small differences.

### E04: Remove the generic look

Owns CAP-6. Redesigns the interface with the `unslop` skill.
**Check:** the OKR-2 test with five new people reaches the Good band.
Moves OKR-2. Needs E02, because the design should follow the site's real job.

Saved for this epic:

- Remove the hardcoded "synthetic v2" label.
- Remove the claim that the globe is navigable "by conversation".

### E05: New repositories

Owns the rest of CAP-4. Finds new projects monthly and places each beside its nearest neighbours.
**Check:** a newly added project appears near similar ones, and no existing position changes.
Moves OKR-4. Needs E02 and E03.

## Deferred decisions and risks

| ID | Question | Who decides | Needed by |
|---|---|---|---|
| OQ-1 | Does the co-author agree to leave Vercel, and which of the two repositories deploys? | Both owners | E01 deploy |
| OQ-2 | Which search method wins, A or B? | E03, by eval score | E03 |
| OQ-3 | Which embedding model can Actions run for new repositories, without an outside service? | E05 | E05 |
| OQ-4 | Is a custom domain wanted? It costs money each year and can expire | Owner | After E01 |

| Risk | Response |
|---|---|
| GitHub does not define "repository activity", so the weekly commit might not keep schedules on | The site shows its data date, so a stop is visible. Since 2026-12-23 the Worker starts the job, and it does not depend on GitHub's schedule |
| GitHub forbids using Actions as part of a serverless application | Jobs only build and publish this project's site (INV-8) |
| People claim issues in comments without being assigned | Show the last update date. Measure it through OKR-1 |
| Sending visitors to maintainers creates unwanted work | List only issues that maintainers labelled themselves |
| Free tiers change | Output is plain static files, which can move to another host |
| Search files are too large for phones | Split them by word, and test on a phone in E01 |
