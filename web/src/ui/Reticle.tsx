import { useShallow } from 'zustand/react/shallow';
import { useGlobeStore } from '../store/useGlobeStore';
import { sceneIndex } from '../globe/Scene';
import { repoIdentity } from '../repo/names';
import { rarity, scoresFor } from '../repo/scores';
import { DOMAIN_PALETTE } from '../globe/palette';
import { degreeOf } from '../graph/format';
import { group } from './num';

const CARD_W = 248;
const CARD_H = 180; // worst case, only used to decide which side has room
const OFFSET = 26;

/**
 * A card for the hovered project, joined to its dot by a hairline. The dot's own
 * marker is drawn by the point shader.
 *
 * Drawn in the HUD layer rather than in the scene: screen-space UI belongs in
 * the DOM, where it gets crisp text rendering, real fonts, and selectable
 * content for free — none of which a canvas-drawn label has.
 */
export function Reticle() {
  const anchor = useGlobeStore(useShallow((s) => s.anchor));
  const hoveredId = useGlobeStore((s) => s.hoveredId);

  const ref = sceneIndex.resolve(hoveredId);
  if (!ref || !anchor.visible) return null;

  const identity = repoIdentity(ref.repoId, ref.domain);
  const domains = sceneIndex.manifest?.domains ?? [];
  const graph = sceneIndex.graph;

  const degree = graph ? degreeOf(graph, hoveredId) : { in: 0, out: 0 };
  // Same measured global scale as the detail panel. This card used to show an
  // in-corpus PageRank percentile labelled "top X%", which was both a different
  // number and a different meaning from the panel one click later.
  const scores = scoresFor(hoveredId);

  // Flip the card to whichever side has room, so it never runs off the edge.
  const flipX = anchor.x + OFFSET + CARD_W > window.innerWidth;
  const flipY = anchor.y + OFFSET + CARD_H > window.innerHeight;
  const cardX = anchor.x + (flipX ? -OFFSET : OFFSET);
  const cardY = anchor.y + (flipY ? -OFFSET : OFFSET);

  return (
    <div className="reticle" aria-hidden="true">
      <svg>
        <line x1={anchor.x} y1={anchor.y} x2={cardX} y2={cardY} />
      </svg>

      <div
        className="reticle__card card"
        style={{
          left: cardX,
          top: cardY,
          width: CARD_W,
          transform: `translate(${flipX ? '-100%' : 0}, ${flipY ? '-100%' : 0})`,
        }}
      >
        <strong>{identity.name}</strong>
        <span className="muted">{identity.org}</span>
        <span className="region">
          <span className="swatch" style={{ background: DOMAIN_PALETTE[ref.domain] }} />
          {domains[ref.domain] ?? '—'}
        </span>
        <dl className="facts">
          <dt>Rank by stars</dt>
          <dd>{rarity(scores.starRank)}</dd>
          {scores.score !== undefined && (
            <>
              <dt>Score</dt>
              <dd>{scores.score.toFixed(1)}</dd>
            </>
          )}
          <dt>Dependents</dt>
          <dd>{group(degree.in)}</dd>
          <dt>Dependencies</dt>
          <dd>{group(degree.out)}</dd>
        </dl>
      </div>
    </div>
  );
}
