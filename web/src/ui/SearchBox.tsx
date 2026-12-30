import { useState, useRef, useEffect } from 'react';
import { Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useGlobeStore } from '../store/useGlobeStore';
import { sceneIndex } from '../globe/Scene';
import { globeCamera } from '../camera/Rig';
import { allNames, identityOf, whenNamed } from '../repo/names';
import { createSearchClient } from '../search/client';

const MAX_RESULTS = 5;

const searchRepos = createSearchClient(allNames);

interface SearchResult {
  id: number; // global picking id
  name: string;
  org: string;
}

export function SearchBox() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [approachable, setApproachable] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Debounce, so half-typed words do not each fetch their index files
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Highlighted row for keyboard navigation. -1 = the input itself.
  const [active, setActive] = useState(-1);

  // Dismiss on click outside, or on focus moving out of the widget entirely.
  // `mousedown` alone strands keyboard users: tabbing away left the dropdown
  // open over the globe with no way to close it.
  useEffect(() => {
    const onPointer = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  const { data: results, isLoading, isError, error } = useQuery({
    queryKey: ['search', debouncedQuery, approachable],
    queryFn: async (): Promise<SearchResult[]> => {
      // Without all the names, a search would miss projects and not say so.
      await whenNamed();
      const ids = await searchRepos(debouncedQuery, { limit: MAX_RESULTS, approachable });
      return ids.map((id) => {
        const { org, name } = identityOf(id);
        if (!name) throw new Error('Some names did not load. Reload the page to try again.');
        return { id, org, name };
      });
    },
    enabled: debouncedQuery.trim().length > 0,
    // Default is 3 retries with backoff, which left a failed load showing
    // "Searching…" for ~13 seconds before admitting anything was wrong. One
    // retry still absorbs a single dropped request without hiding an outage.
    retry: 1,
  });

  const onSelect = (repo: SearchResult) => {
    setIsOpen(false);
    
    const store = useGlobeStore.getState();
    store.setSelected(repo.id);

    // Try to resolve in the scene to fly to it
    const ref = sceneIndex.resolve(repo.id);
    if (ref) {
      void globeCamera.flyToDirections([ref.direction], { padding: 0.05 });
    }
  };

  const isSettled = useGlobeStore((s) => s.namesSettled);
  const typed = debouncedQuery.trim().length > 0;
  const open = isOpen && typed;
  const rows = results ?? [];

  // Arrow keys move the highlight, Enter commits it, Escape closes. Without
  // this the dropdown was reachable only by tabbing through every row, and
  // there was no way to dismiss it from the keyboard at all.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setActive(-1);
      return;
    }
    if (!open || rows.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % rows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? rows.length - 1 : i - 1));
    } else if (e.key === 'Enter' && active >= 0 && rows[active]) {
      // `rows[active]` guard is load-bearing: results arrive async and can
      // shrink under a stale highlight index.
      e.preventDefault();
      onSelect(rows[active]);
    }
  };

  return (
    <div className="search-box" ref={containerRef}>
      <Search className="search-box__icon" size={18} strokeWidth={1.75} aria-hidden="true" />
      <input
        type="search"
        className="search-box__input"
        placeholder={approachable ? 'Search beginner-friendly projects' : 'Search projects'}
        aria-label="Search projects"
        value={query}
        role="combobox"
        aria-expanded={open}
        aria-controls="search-results"
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && rows[active] ? `search-opt-${rows[active].id}` : undefined}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
      />

      {isOpen && (
        <div
          className="search-box__results card"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <label
            className="control control--check"
            title="Only show active (pushed in 6 months), licensed projects with a contributing guide and open unassigned good first issues"
          >
            <input type="checkbox" checked={approachable} onChange={(e) => setApproachable(e.target.checked)} />
            Beginner friendly only
          </label>
          {!typed && <p className="search-box__msg muted">Type a name, or what a project does</p>}
          {isLoading && (
            <div className="search-box__msg" role="status">
              {isSettled ? 'Searching…' : 'Loading the names of all projects…'}
            </div>
          )}
          {/* A failed request is not an empty result. This used to render "No
              results found" whether the API returned zero rows or the fetch was
              blocked by CORS, refused, or 500'd — which makes a broken
              deployment indistinguishable from an unlucky query, for the user
              and for anyone debugging it. */}
          {typed && !isLoading && isError && (
            <div className="search-box__msg is-bad" role="alert">
              Search is unavailable. {(error as Error)?.message || 'Request failed'}
            </div>
          )}
          {typed && !isLoading && !isError && rows.length === 0 && (
            <div className="search-box__msg" role="status">No projects match</div>
          )}
          {typed && !isLoading && !isError && rows.length > 0 && (
            <ul className="search-box__list" id="search-results" role="listbox">
              {rows.map((r, i) => (
                <li key={r.id} role="presentation">
                  <button
                    id={`search-opt-${r.id}`}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? 'is-active' : undefined}
                    onMouseEnter={() => setActive(i)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      onSelect(r);
                    }}
                    onClick={() => onSelect(r)}
                  >
                    {r.org && <span className="muted">{r.org}/</span>}
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
