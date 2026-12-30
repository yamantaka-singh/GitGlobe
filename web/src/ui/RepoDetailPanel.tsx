import { useGlobeStore } from '../store/useGlobeStore';
import { sceneIndex } from '../globe/Scene';
import { activityLabel, formatDay } from '../data/activity';
import { loadRepo } from '../data/repos';
import { linksOf, MAX_LINES, type Relation, type RepoLinks } from '../graph/links';
import { allNames, identityOf, labelOf, repoIdentity } from '../repo/names';
import { clusterName } from '../repo/clusters';
import { describe } from '../repo/describe';
import { describeRank, scoresArrived, scoresFor } from '../repo/scores';
import { ARC_KIND_COLOR, DOMAIN_PALETTE } from '../globe/palette';
import { goToCluster, goToProject } from '../camera/goTo';
import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useMemo } from 'react';
import { writeAddress } from '../share/address';
import { isBeginnerFriendly, isEasySetup } from '../search/build';
import { CloseButton } from './CloseButton';
import { CopyLink } from './CopyLink';
import { group } from './num';

/** Hubs have thousands of links; the list is for browsing, the count is exact. */
const MAX_LISTED = 500;

const plural = (n: number, one: string, many: string) => `${group(n)} ${n === 1 ? one : many}`;

const NO_LINKS: RepoLinks = { dependent: [], dependency: [], together: [] };

/** The link lists, with the colour their lines have on the globe. */
const LISTS = [
  { key: 'dependent', label: 'Dependents', line: ARC_KIND_COLOR[3] },
  { key: 'dependency', label: 'Dependencies', line: ARC_KIND_COLOR[0] },
  { key: 'together', label: 'Starred by the same people', line: ARC_KIND_COLOR[2] },
] as const;

/**
 * All hooks are called unconditionally at the top of this component,
 * before any early returns — this is required by React's Rules of Hooks.
 */
export function RepoDetailPanel() {
  // ---- hooks (unconditional, always in the same order) ----------------------
  const selectedId = useGlobeStore((s) => s.selectedId);
  const setSelected = useGlobeStore((s) => s.setSelected);
  const graphReady = useGlobeStore((s) => s.graphReady);
  const graphFailed = useGlobeStore((s) => s.graphFailed);
  const isSettled = useGlobeStore((s) => s.namesSettled);
  useGlobeStore((s) => s.arrivals); // names and scores are read below, and may come while the panel is open

  const ref = selectedId >= 0 ? sceneIndex.resolve(selectedId) : null;
  const repoId = ref?.repoId ?? (selectedId >= 0 ? selectedId + 1 : 0);
  // Null on a device that does not draw this repository's band.
  const domain = ref?.domain ?? null;
  const identity = repoIdentity(repoId, domain ?? 0);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['repo', selectedId, identity.fullName],
    queryFn: () => loadRepo(selectedId, identity.fullName),
    // Its name is part of the check that the row is the right one.
    enabled: selectedId >= 0 && identity.fullName !== '',
    retry: false,
    staleTime: Infinity,
  });
  // Null while loading, on failure, and for a repository GitHub does not show.
  const repo = data && !data.missing ? data : null;

  const [showList, setShowList] = useState<Relation | null>(null);

  /**
   * On a phone the panel is a bottom sheet capped at 50vh — half the screen —
   * and selecting a node flies it to the centre, i.e. directly behind the
   * sheet. You could not see the thing you had just tapped. It now opens as a
   * peek showing name, stars and language, and expands on demand. Desktop is
   * unaffected: there the panel is a side rail and covers nothing.
   */
  const [expanded, setExpanded] = useState(
    () => !(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 860px)').matches),
  );

  const graph = graphReady ? sceneIndex.graph : null;
  const links = useMemo(
    () => (graph && selectedId >= 0 ? linksOf(graph, selectedId) : NO_LINKS),
    [graph, selectedId],
  );

  useEffect(() => {
    setShowList(null);
    if (window.matchMedia?.('(max-width: 860px)').matches) setExpanded(false);
  }, [selectedId]);

  // ---- early exits (after all hooks) ----------------------------------------
  if (selectedId < 0) return null;

  // ---- derive display values ------------------------------------------------
  const domains = sceneIndex.manifest?.domains ?? [];
  // Global standing, measured against GitHub's real star distribution rather
  // than against the 87k repositories we happen to hold. The old line here was
  // an in-corpus PageRank percentile labelled only "Top X%" — but every repo in
  // this corpus already clears ~66 stars, which is the top 0.2% of GitHub, so
  // that number understated standing by roughly 500x while reading as global.
  const scores = scoresFor(selectedId);

  const url = `https://github.com/${identity.fullName}`;
  // '' when its name did not load, and then there is nothing to share.
  const address = writeAddress({ kind: 'project', id: selectedId }, allNames(), sceneIndex.manifest);

  const cluster = ref ? clusterName(sceneIndex.manifest, ref.cluster) : '';
  const described = repo ? describe(repo, cluster) : null;

  // The teacher's sentence when there is one, GitHub's description otherwise.
  //
  // These are different kinds of claim and the UI has to say which it is
  // showing. GitHub's description was written by the project's own authors
  // about their own work; the summary is a machine's reading of their README,
  // published under their name. It carries a marker and a link to the README so
  // the source of truth is one click away.
  //
  // The snapshot already holds null when the README was too thin to describe, so a
  // low-signal repo shows the authors' own words rather than a confident
  // sentence inferred from a title and a badge row.
  const summary = repo?.summary ?? null;

  // Shared rules with search/build.ts so badges and search filters never drift.
  const beginnerFriendly = repo ? isBeginnerFriendly(repo) : false;
  const easySetup = repo ? isEasySetup(repo) : false;

  const activity = repo?.pushedAt ? activityLabel(repo.pushedAt, repo.checkedAt) : null;
  const isArchived = repo?.archived ?? false;
  const goodFirstIssues =
    typeof repo?.goodFirstIssues === 'number' && repo.goodFirstIssues > 0
      ? `open, unassigned: ${plural(repo.goodFirstIssues, 'good first issue', 'good first issues')}`
      : null;
  const facts = repo
    ? [`${group(repo.stars)} stars`, repo.language, repo.license, activity, goodFirstIssues].filter(Boolean)
    : [];

  const hasPackageLinks = links.dependent.length + links.dependency.length > 0;
  /** Most projects are not packages, so a 0 there would claim more than the data knows. */
  const countOf = (key: Relation) => (key === 'together' || hasPackageLinks ? group(links[key].length) : 'None found');
  const activeList = showList ? links[showList].slice(0, MAX_LISTED) : [];

  const onSelectNode = (id: number) => {
    setShowList(null); // Reset when navigating
    goToProject(id);
  };

  return (
    <div
      className={`detail-panel card${expanded ? '' : ' detail-panel--peek'}`}
      role="dialog"
      aria-label="Project details"
    >
      <CloseButton label="Close details" onClick={() => setSelected(-1)} />

      <header>
        <h2>{labelOf(identity.name, isSettled)}</h2>
        <span className="muted">{identity.org}</span>
        {domain !== null && (
          <span className="region">
            <span className="swatch" style={{ background: DOMAIN_PALETTE[domain] }} />
            {domains[domain] ?? '—'}
          </span>
        )}
        {ref && cluster && (
          <button className="cluster-link" onClick={() => goToCluster(ref.cluster)}>
            Neighbourhood: {cluster}
          </button>
        )}
      </header>

      {isError && (
        <p className="alert" role="alert">
          Couldn't load this project's details. {(error as Error)?.message || 'Request failed'}
        </p>
      )}

      {data?.missing && (
        <p className="alert" role="status">
          This repository is not available on GitHub.
        </p>
      )}

      {/* One block, so the phone peek hides the notice together with the summary it is about. */}
      {(summary || isLoading || repo) && (
        <div className="detail-panel__desc">
          <p className={summary || described?.own ? undefined : 'muted'}>
            {isLoading ? 'Loading…' : (summary ?? described?.text ?? '—')}
          </p>
          {summary && (
            <p className="note">
              AI summary, may be wrong.{' '}
              <a href={`${url}#readme`} target="_blank" rel="noopener noreferrer">
                Read the README
              </a>
            </p>
          )}
        </div>
      )}

      {repo && (
        <div>
          {(beginnerFriendly || easySetup || isArchived) && (
            <p className="detail-panel__flags">
              {isArchived && <strong className="is-bad">Archived</strong>}
              {beginnerFriendly && <strong className="is-good">Beginner friendly</strong>}
              {easySetup && <strong className="is-good">Easy setup</strong>}
            </p>
          )}
          <p>{facts.join(' · ')}</p>
        </div>
      )}

      {/* The peek hides the lists, so it says that they are there. */}
      {!expanded && graph && hasPackageLinks && (
        <button className="cluster-link detail-panel__counts" onClick={() => setExpanded(true)}>
          {plural(links.dependent.length, 'dependent', 'dependents')} ·{' '}
          {plural(links.dependency.length, 'dependency', 'dependencies')}
        </button>
      )}

      <div className="detail-panel__actions">
        {!data?.missing && identity.fullName && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn--primary">
            View on GitHub
          </a>
        )}
        {address && <CopyLink key={address} address={address} />}
        <button
          className="btn detail-panel__expand"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? 'Less' : 'More'}
        </button>
      </div>

      <div className="links">
        {LISTS.map(({ key, label, line }) => (
          <button
            key={key}
            className="btn"
            aria-expanded={showList === key}
            aria-pressed={showList === key}
            aria-label={`${label}: ${graph ? countOf(key) : graphFailed ? 'not loaded' : 'loading'}`}
            onClick={() => setShowList(showList === key ? null : key)}
          >
            <span>
              <span className="line-key" style={{ background: line }} />
              {label}
            </span>
            <strong>{graph ? countOf(key) : graphFailed ? '—' : '…'}</strong>
          </button>
        ))}
        {graph && !hasPackageLinks && (
          <p className="note">
            Dependents and dependencies are known only for packages on npm, PyPI, Cargo and RubyGems.
          </p>
        )}
      </div>

      {showList && (
        <div className="detail-panel__list">
          <h3>{LISTS.find((l) => l.key === showList)?.label}</h3>
          {LISTS.reduce((sum, { key }) => sum + links[key].length, 0) > MAX_LINES && (
            <p className="note">The globe draws the {MAX_LINES} strongest links.</p>
          )}
          {activeList.length === 0 && (
            <p className="note">
              {graph ? 'None on this map' : graphFailed ? 'The links did not load. Reload the page to try again.' : 'Loading…'}
            </p>
          )}
          <ul>
            {activeList.map((id) => (
              <li key={id}>
                <button onClick={() => onSelectNode(id)}>{labelOf(identityOf(id).fullName, isSettled)}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="facts">
        <dt>Stars rank</dt>
        {/* Ranks load last, and only for the bands that are drawn. Until then one is unknown, not absent. */}
        <dd>{ref && scoresArrived(selectedId) ? describeRank(scores.starRank) : '—'}</dd>
        {scores.score !== undefined && (
          <>
            <dt>Score</dt>
            <dd>{scores.score.toFixed(1)} of 100</dd>
          </>
        )}
        {scores.brain !== undefined && (
          <>
            <dt>Quality</dt>
            <dd>{scores.brain.toFixed(1)} of 100</dd>
          </>
        )}
        {repo && (
          <>
            <dt>Checked</dt>
            <dd>{formatDay(repo.checkedAt)}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
