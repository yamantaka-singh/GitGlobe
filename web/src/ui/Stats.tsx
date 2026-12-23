import { useGlobeStore } from '../store/useGlobeStore';
import { CloseButton } from './CloseButton';
import { group } from './num';

/** What is on the map, in three numbers, and the one thing a visitor may want to switch off. */
export function Stats({ projects, links, regions, children }: {
  projects: number;
  links: number;
  regions: number;
  /** More for its makers, in development only. */
  children?: React.ReactNode;
}) {
  const autoRotate = useGlobeStore((s) => s.autoRotate);
  return (
    <section className="telemetry card" aria-label="Stats">
      <CloseButton label="Close stats" onClick={() => useGlobeStore.getState().setShowTelemetry(false)} />
      <h2>Stats</h2>
      <dl className="facts">
        <dt>Projects</dt>
        <dd>{group(projects)}</dd>
        {links > 0 && (
          <>
            <dt>Links between projects</dt>
            <dd>{group(links)}</dd>
          </>
        )}
        <dt>Regions</dt>
        <dd>{regions}</dd>
      </dl>
      <label className="control--check">
        <input
          type="checkbox"
          checked={autoRotate}
          onChange={(e) => useGlobeStore.getState().setAutoRotate(e.target.checked)}
        />
        Turn the globe slowly
      </label>
      {children}
    </section>
  );
}
