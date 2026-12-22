import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGlobeStore } from '../store/useGlobeStore';
import { sceneIndex } from '../globe/Scene';
import { labelOf, repoIdentity } from '../repo/names';
import { rarity, scoresFor } from '../repo/scores';
import { DOMAIN_PALETTE } from '../globe/palette';
import { linksOf } from '../graph/links';
import { group } from './num';

const CARD_W = 240;
const CARD_H = 130; // worst case, only used to decide which side has room
const OFFSET = 22;
const EDGE = 8;

/**
 * A card for the hovered project, beside its dot. The dot's own marker is drawn by
 * the point shader.
 *
 * Drawn in the HUD layer rather than in the scene: screen-space UI belongs in
 * the DOM, where it gets crisp text rendering, real fonts, and selectable
 * content for free — none of which a canvas-drawn label has.
 */
export function Reticle() {
  const anchor = useGlobeStore(useShallow((s) => s.anchor));
  const hoveredId = useGlobeStore((s) => s.hoveredId);
  const isSettled = useGlobeStore((s) => s.namesSettled);
  useGlobeStore((s) => s.arrivals); // names and scores are read below, and may come while the card is open

  // The card moves with its dot, and a hub has thousands of links to sort.
  const graph = useGlobeStore((s) => s.graphReady) ? sceneIndex.graph : null;
  const dependents = useMemo(
    () => (graph && hoveredId >= 0 ? linksOf(graph, hoveredId).dependent.length : 0),
    [graph, hoveredId],
  );

  const ref = sceneIndex.resolve(hoveredId);
  if (!ref || !anchor.visible) return null;

  const identity = repoIdentity(ref.repoId, ref.domain);
  const domains = sceneIndex.manifest?.domains ?? [];
  // Same measured global scale as the detail panel. This card used to show an
  // in-corpus PageRank percentile labelled "top X%", which was both a different
  // number and a different meaning from the panel one click later.
  const scores = scoresFor(hoveredId);

  // Flip the card to whichever side has room, and keep it on a narrow screen
  // where neither side does.
  const flipX = anchor.x + OFFSET + CARD_W > window.innerWidth;
  const flipY = anchor.y + OFFSET + CARD_H > window.innerHeight;
  const left = flipX ? anchor.x - OFFSET - CARD_W : anchor.x + OFFSET;
  const cardX = Math.max(EDGE, Math.min(window.innerWidth - CARD_W - EDGE, left));
  const cardY = anchor.y + (flipY ? -OFFSET : OFFSET);

  return (
    <div className="reticle" aria-hidden="true">
      <div
        className="reticle__card card"
        style={{ left: cardX, top: cardY, width: CARD_W, transform: flipY ? 'translateY(-100%)' : undefined }}
      >
        <strong>{labelOf(identity.name, isSettled)}</strong>
        <span className="muted">{identity.org}</span>
        <span className="region">
          <span className="swatch" style={{ background: DOMAIN_PALETTE[ref.domain] }} />
          {domains[ref.domain] ?? '—'}
        </span>
        {scores.starRank !== undefined && <span className="note">{rarity(scores.starRank)} by stars</span>}
        {dependents > 0 && (
          <span className="note">
            {group(dependents)} {dependents === 1 ? 'project depends' : 'projects depend'} on it
          </span>
        )}
      </div>
    </div>
  );
}
