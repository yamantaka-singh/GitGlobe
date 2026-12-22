import { useGlobeStore } from '../store/useGlobeStore';
import { sceneIndex } from '../globe/Scene';
import { activityLabel, formatDay } from '../data/activity';
import { loadRepo } from '../data/repos';
import { linksOf, type RepoLinks } from '../graph/links';
import { identityOf, repoIdentity } from '../repo/names';
import { describeRank, scoresFor } from '../repo/scores';
import { DOMAIN_PALETTE } from '../globe/shaders';
import { globeCamera } from '../camera/Rig';
import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { group } from './num';

/** Hubs have thousands of links; the list is for browsing, the count is exact. */
const MAX_LISTED = 500;

const NO_LINKS: RepoLinks = { dependents: [], dependencies: [], alternatives: [] };

function rgb(i: number) {
  const c = DOMAIN_PALETTE[i % DOMAIN_PALETTE.length];
  return `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
}

/**
 * All hooks are called unconditionally at the top of this component,
 * before any early returns — this is required by React's Rules of Hooks.
 */
export function RepoDetailPanel() {
  // ---- hooks (unconditional, always in the same order) ----------------------
  const selectedId = useGlobeStore((s) => s.selectedId);
  const setSelected = useGlobeStore((s) => s.setSelected);
  const graphReady = useGlobeStore((s) => s.graphReady);

  const ref = selectedId >= 0 ? sceneIndex.resolve(selectedId) : null;
  const repoId = ref?.repoId ?? (selectedId >= 0 ? selectedId + 1 : 0);
  // Null on a device that does not draw this repository's band.
  const domain = ref?.domain ?? null;
  const identity = repoIdentity(repoId, domain ?? 0);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['repo', selectedId, identity.fullName],
    queryFn: () => loadRepo(selectedId, identity.fullName),
    enabled: selectedId >= 0,
    retry: false,
    staleTime: Infinity,
  });
  // Null while loading, on failure, and for a repository GitHub does not show.
  const repo = data && !data.missing ? data : null;

  const [showList, setShowList] = useState<'dependents' | 'dependencies' | 'alternatives' | null>(null);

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

  const colour = domain === null ? '#94A3B8' : rgb(domain);
  const domainName = domain === null ? '—' : (domains[domain] ?? '—');
  const url = `https://github.com/${identity.fullName}`;

  const description = isLoading ? 'Loading…' : (repo?.description ?? '—');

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

  // Same 50-point bar the "Beginner friendly" search filter uses
  // (`isApproachable` in search/build.ts) — kept identical so a repo the
  // filter would surface is the same one this badge calls friendly. The score
  // comes from the teacher where one rated this repo, the student everywhere
  // else; either way it never read `stars` to get there.
  const onboardingEase = repo?.onboardingEase ?? null;
  const isBeginnerFriendly = onboardingEase !== null && onboardingEase >= 50;

  const activity = repo?.pushedAt ? activityLabel(repo.pushedAt, repo.checkedAt) : null;
  const isArchived = repo?.archived ?? false;
  const license = repo?.license ?? null;

  const activeList = showList ? links[showList].slice(0, MAX_LISTED) : [];

  const onSelectNode = (id: number) => {
    setSelected(id);
    setShowList(null); // Reset when navigating
    const target = sceneIndex.resolve(id);
    if (target) void globeCamera.flyToDirections([target.direction], { padding: 0.05 });
  };

  return (
    <motion.div 
      className={`detail-panel${expanded ? "" : " detail-panel--peek"}`} 
      role="dialog" 
      aria-label="Repository Details"
      initial={{ opacity: 0, y: 40, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring' as const, damping: 22, stiffness: 150 } }}
      exit={{ opacity: 0, y: 30, scale: 0.95, transition: { duration: 0.2 } }}
    >
      <button
        className="detail-panel__close"
        onClick={() => setSelected(-1)}
        aria-label="Close details"
      >
        ×
      </button>

      <div className="detail-panel__header">
        <span className="dot" style={{ background: colour }} />
        <h2 className="detail-panel__title">{identity.name}</h2>
      </div>
      <div className="detail-panel__org">{identity.org}</div>


      {isError && (
        <p className="detail-panel__error" role="alert">
          Couldn't load this repository's details.
          <span className="muted"> {(error as Error)?.message || 'Request failed'}</span>
        </p>
      )}

      {data?.missing && (
        <p className="detail-panel__error" role="status">
          This repository is not available on GitHub.
        </p>
      )}

      {summary ? (
        <>
          <p className="detail-panel__desc">{summary}</p>
          <p className="detail-panel__attribution">
            AI-generated from the README — may be inaccurate.{' '}
            <a href={`${url}#readme`} target="_blank" rel="noopener noreferrer">
              Read the README
            </a>
          </p>
        </>
      ) : (
        (isLoading || repo) && <p className="detail-panel__desc">{description}</p>
      )}

      {(license || activity || isBeginnerFriendly || isArchived) && (
        <div className="detail-panel__badges">
          {isArchived && <span className="badge badge--warn">Archived</span>}
          {isBeginnerFriendly && <span className="badge badge--good">Beginner friendly</span>}
          {activity && <span className="badge">{activity}</span>}
          {license && <span className="badge">{license}</span>}
        </div>
      )}

      {repo && (
        <>
          <div className="detail-panel__meta" style={{ color: '#FFFFFF' }}>
            <span className="meta-item">
              <span className="meta-icon" style={{ color: '#FACC15' }}>★</span>{' '}
              {group(repo.stars)}
            </span>
            <span className="meta-item">
              <span className="meta-icon" style={{ color: colour }}>●</span>{' '}
              {repo.language ?? 'Unknown'}
            </span>
          </div>
          <p className="detail-panel__attribution">Checked {formatDay(repo.checkedAt)}</p>
        </>
      )}

      <button
        className="detail-panel__expand"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        {expanded ? 'Less ▲' : 'More ▼'}
      </button>

      <dl className="detail-panel__stats">
        <dt>Domain</dt>
        <dd style={{ color: '#FFFFFF' }}>{domainName}</dd>
        <dt>Global rank</dt>
        {/* Ranks load with the band, so an undrawn repository's is unknown, not absent. */}
        <dd style={{ color: '#FFFFFF' }}>{ref ? describeRank(scores.starRank) : '—'}</dd>
        {scores.score !== undefined && (
          <>
            <dt>Score</dt>
            <dd style={{ color: '#FFFFFF' }}>
              {scores.score.toFixed(1)}
              <span style={{ opacity: 0.55 }}> / 100</span>
            </dd>
          </>
        )}
        {scores.brain !== undefined && (
          <>
            <dt>Quality</dt>
            <dd style={{ color: '#FFFFFF' }}>
              {scores.brain.toFixed(1)}
              <span style={{ opacity: 0.55 }}> / 100</span>
            </dd>
          </>
        )}
        <dt>Dependents</dt>
        <dd style={{ color: '#FFFFFF' }}>
          <button 
            className="hud-link" 
            onClick={() => setShowList(showList === 'dependents' ? null : 'dependents')}
            style={{ textDecoration: 'underline', background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0 }}
          >
            {graph ? group(links.dependents.length) : '…'}
          </button>
        </dd>
        <dt>Dependencies</dt>
        <dd style={{ color: '#FFFFFF' }}>
          <button 
            className="hud-link" 
            onClick={() => setShowList(showList === 'dependencies' ? null : 'dependencies')}
            style={{ textDecoration: 'underline', background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0 }}
          >
            {graph ? group(links.dependencies.length) : '…'}
          </button>
        </dd>
        <dt>Alternatives</dt>
        <dd style={{ color: '#FFFFFF' }}>
          <button 
            className="hud-link" 
            onClick={() => setShowList(showList === 'alternatives' ? null : 'alternatives')}
            style={{ textDecoration: 'underline', background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0 }}
          >
            {graph ? group(links.alternatives.length) : '…'}
          </button>
        </dd>
        <dt>Focus Arcs</dt>
        <dd style={{ color: '#FFFFFF' }}><FocusArcCounter /></dd>
      </dl>

      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="detail-panel__link"
      >
        View on GitHub
      </a>

      {showList && (
        <div className="detail-panel__list-container" style={{ marginTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.2)', paddingTop: '0.5rem' }}>
          <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem', color: '#888' }}>
            {showList === 'dependents' ? 'Dependents' : showList === 'dependencies' ? 'Dependencies' : 'Alternatives'}
          </h3>
          <div style={{ maxHeight: '180px', overflowY: 'auto' }}>
            {activeList.length === 0 && <div style={{ color: '#888', fontSize: '0.8rem' }}>{graph ? 'No edges found.' : 'Loading…'}</div>}
            {activeList.map((id) => (
              <button 
                key={id} 
                onClick={() => onSelectNode(id)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  color: '#fff',
                  cursor: 'pointer',
                  padding: '4px 0',
                  fontSize: '0.875rem'
                }}
              >
                {identityOf(id).fullName}
              </button>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

function FocusArcCounter() {
  const focusArcCount = useGlobeStore((s) => s.focusArcCount);
  return <>{focusArcCount}</>;
}

