import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { seeded } from '../globe/seeded';
import {
  BLOWS,
  BREAK_SECONDS,
  breakGlass,
  CHIP_SECONDS,
  CRACK_SECONDS,
  type Glass,
  LOOSE_SECONDS,
  type Point,
  shardPose,
} from './glass';
import { mayStrike, RAISED } from './hammer';
import { type Ctx, paintCracks, paintFall, paintWhole } from './paint';

const SIZES = [
  [320, 568],
  [390, 844],
  [844, 390],
  [1440, 900],
  [2560, 1080],
  [3440, 600],
  [300, 2000],
] as const;
const SEEDS = Array.from({ length: 12 }, (_, i) => i * 7919 + 1);

const panes = SIZES.flatMap(([width, height]) =>
  SEEDS.map((seed) => ({ width, height, seed, glass: breakGlass(width, height, seed) })),
);

const key = (p: Point) => `${p.x},${p.y}`;
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function areaOf(corners: readonly Point[]) {
  return corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);
}

function holds(corners: readonly Point[], x: number, y: number) {
  let inside = false;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside;
  });
  return inside;
}

describe('breakGlass', () => {
  it('gives the same glass for the same size and seed, and another for another seed', () => {
    expect(breakGlass(390, 844, 5)).toEqual(breakGlass(390, 844, 5));
    expect(breakGlass(390, 844, 5).nodes).not.toEqual(breakGlass(390, 844, 6).nodes);
  });

  it('makes no more pieces than a phone can move', () => {
    for (const { glass, width } of panes) {
      expect(glass.shards.length).toBeGreaterThan(120);
      expect(glass.shards.length).toBeLessThan(width < 500 ? 450 : 650);
    }
  });

  it('covers the pane exactly', () => {
    for (const { glass, width, height } of panes) {
      const areas = glass.shards.map((s) => areaOf(s.corners));
      expect(Math.min(...areas)).toBeGreaterThan(0);
      expect(areas.reduce((a, b) => a + b, 0) / (width * height)).toBeCloseTo(1, 9);
    }
  });

  it('shares every inner edge between exactly two shards', () => {
    for (const { glass, width, height } of panes) {
      const uses = new Map<string, number>();
      let rim = 0;
      for (const { corners } of glass.shards) {
        corners.forEach((a, i) => {
          const b = corners[(i + 1) % corners.length]!;
          const onRim =
            (a.x === 0 && b.x === 0) ||
            (a.y === 0 && b.y === 0) ||
            (a.x === width && b.x === width) ||
            (a.y === height && b.y === height);
          if (onRim) {
            rim += far(a, b);
            return;
          }
          const edge = [key(a), key(b)].sort().join(' ');
          uses.set(edge, (uses.get(edge) ?? 0) + 1);
        });
      }
      expect([...new Set(uses.values())]).toEqual([2]);
      expect(uses.size).toBe(glass.edges.length);
      expect(rim).toBeCloseTo(2 * (width + height), 6);
    }
  });

  it('puts a random point in exactly one shard', () => {
    const random = seeded(99);
    for (const { glass, width, height } of panes) {
      for (let i = 0; i < 40; i++) {
        const x = random() * width;
        const y = random() * height;
        expect(glass.shards.filter((s) => holds(s.corners, x, y))).toHaveLength(1);
      }
    }
  });

  it('survives a window without a size', () => {
    for (const size of [0, -5, NaN, Infinity]) {
      const { shards } = breakGlass(size, size, 1);
      expect(shards.every((s) => s.corners.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))).toBe(true);
    }
  });
});

describe('the blows', () => {
  it('land low on the left, at the top, at the right, and in the middle, with room between them', () => {
    for (const { glass, width, height } of panes) {
      const [low, top, side, middle] = glass.hits.map((hit) => ({ x: hit.x / width, y: hit.y / height })) as [Point, Point, Point, Point];
      expect(low.x).toBeLessThan(0.35);
      expect(low.y).toBeGreaterThan(0.6);
      expect(top.y).toBeLessThan(0.25);
      expect(side.x).toBeGreaterThan(0.75);
      expect([middle.x, middle.y]).toEqual([0.5, 0.44]); // where `motion.ts` puts the planet
    }
  });

  it('each send out many rays', () => {
    for (const { glass, width, height } of panes) {
      if (Math.min(width, height) < 320) continue;
      glass.hits.forEach((hit, blow) => {
        const heart = glass.nodes.findIndex((n) => n.x === hit.x && n.y === hit.y);
        const rays = glass.edges.filter((e) => e.from === heart);
        expect(rays.length).toBeGreaterThan(6);
        expect(rays.every((e) => e.blow === blow)).toBe(true);
      });
    }
  });

  it('never cross an older crack: a later one ends there', () => {
    for (const { glass } of panes) {
      const isRim = ({ x, y }: Point) => x === 0 || y === 0 || x === glass.width || y === glass.height;
      const meet = new Map<number, number[]>();
      for (const { from, to, blow } of glass.edges) for (const n of [from, to]) meet.set(n, [...(meet.get(n) ?? []), blow]);
      // An older crack goes on both ways from the place where a later one meets it.
      const wrong = [...meet].filter(([n, blows]) => {
        const first = Math.min(...blows);
        return !isRim(glass.nodes[n]!) && blows.some((b) => b > first) && blows.filter((b) => b === first).length < 2;
      });
      expect(wrong).toEqual([]);
    }
  });

  it('crack from the hammer outward, and are done in time', () => {
    for (const { glass } of panes) {
      const wrong = glass.edges.filter(({ from, to, blow, start, end }) => {
        const hit = glass.hits[blow]!;
        const isOutward = far(glass.nodes[from]!, hit) <= far(glass.nodes[to]!, hit);
        return !isOutward || start < 0 || end <= start || end >= CRACK_SECONDS[blow]! + 0.05;
      });
      expect(wrong).toEqual([]);
    }
    expect(CRACK_SECONDS[BLOWS - 1]! + 0.05).toBeLessThan(LOOSE_SECONDS);
  });

  it('leave the pane standing until the last one, which goes all through it', () => {
    for (const { glass } of panes) {
      const free = (blow: number) => glass.shards.filter((s) => s.blow <= blow).reduce((sum, s) => sum + areaOf(s.corners), 0);
      expect(free(BLOWS - 2) / (glass.width * glass.height)).toBeLessThan(0.75);
    }
    // The pane that visitors see has no large plate left.
    for (const [width, height] of SIZES) {
      const largest = Math.max(...breakGlass(width, height).shards.map((s) => areaOf(s.corners)));
      expect(largest / (width * height)).toBeLessThan(0.06);
    }
  });
});

describe('mayStrike', () => {
  /** Swings until nothing more happens, at 60 frames a second, and gives the seconds of each blow. */
  const play = (progress: (t: number) => number, hereAt: number, isStill = false) => {
    let hammer = RAISED;
    const blows: number[] = [];
    for (let i = 0; i < 1200; i++) {
      hammer = { ...hammer, since: hammer.since + 1 / 60 };
      const t = i / 60;
      if (!mayStrike(hammer, progress(t), t >= hereAt, isStill)) continue;
      hammer = { blow: hammer.blow + 1, since: 0 };
      blows.push(t);
    }
    return blows;
  };

  it('strikes four times in about two seconds when the map is already here', () => {
    const blows = play(() => 1, 0);
    expect(blows).toHaveLength(BLOWS);
    expect(blows[0]).toBeGreaterThan(0.2);
    expect(blows[3]).toBeLessThan(2.1);
    // The grains of one blow are down before the next.
    blows.slice(1).forEach((t, i) => expect(t - blows[i]!).toBeGreaterThan(CHIP_SECONDS));
  });

  it('strikes as the map arrives, and keeps the last blow for all of it', () => {
    const blows = play((t) => Math.min(0.99, t / 10), 12);
    expect(blows).toHaveLength(BLOWS);
    expect(blows[1]).toBeCloseTo(4, 1);
    expect(blows[2]).toBeCloseTo(7.5, 1);
    expect(blows[3]).toBeCloseTo(12, 1);
  });

  it('never strikes the last time without the map', () => {
    expect(play(() => 0.99, Infinity)).toHaveLength(BLOWS - 1);
    expect(play(() => NaN, Infinity)).toHaveLength(0);
  });

  it('does not make anyone wait for a swing that they will not see', () => {
    expect(play(() => 1, 0, true).at(-1)).toBeLessThan(0.1);
  });
});

describe('shardPose', () => {
  const glass = breakGlass(1440, 900, 11);

  it('leaves every shard in place until the pane has cracked right across', () => {
    for (const shard of glass.shards) {
      for (const seconds of [0, 0.2, LOOSE_SECONDS]) {
        const { x, y, turn, squash, scale, alpha } = shardPose(shard, glass, seconds);
        expect([x, y, turn].map(Math.abs)).toEqual([0, 0, 0]);
        expect([squash, scale, alpha]).toEqual([1, 1, 1]);
      }
    }
  });

  it('lets the first piece go at LOOSE_SECONDS, and the others after it', () => {
    const moved = (seconds: number) => glass.shards.filter((s) => shardPose(s, glass, seconds).y !== 0).length;
    expect(moved(LOOSE_SECONDS + 0.02)).toBeGreaterThan(0);
    expect(moved(LOOSE_SECONDS + 0.02)).toBeLessThan(glass.shards.length / 2);
    expect(moved(LOOSE_SECONDS + 0.6)).toBe(glass.shards.length);
  });

  it('has every shard gone at the end', () => {
    for (const { glass: pane } of panes) {
      for (const shard of pane.shards) expect(shardPose(shard, pane, BREAK_SECONDS).alpha).toBe(0);
    }
  });

  it('moves without a jump, and ends up falling', () => {
    let [move, tumble, fade] = [0, 0, 0];
    for (const shard of glass.shards) {
      let last = shardPose(shard, glass, 0);
      for (let ms = 8; ms < BREAK_SECONDS * 1000; ms += 8) {
        const pose = shardPose(shard, glass, ms / 1000);
        move = Math.max(move, Math.hypot(pose.x - last.x, pose.y - last.y));
        tumble = Math.max(tumble, Math.abs(pose.squash - last.squash));
        fade = Math.max(fade, Math.abs(pose.alpha - last.alpha));
        last = pose;
      }
      expect(last.y).toBeGreaterThan(300);
    }
    expect(move).toBeLessThan(40);
    expect(tumble).toBeLessThan(0.1);
    expect(fade).toBeLessThan(0.1);
  });
});

/** Stands in for a 2D context and writes down what is asked of it. */
function recorder(width = 390, height = 844) {
  const calls: string[] = [];
  const settings = new Map<string, Set<unknown>>();
  const ctx = new Proxy(
    { canvas: { width, height } },
    {
      get: (target, name) =>
        name === 'canvas'
          ? target.canvas
          : (...args: unknown[]) => {
              calls.push(String(name));
              for (const n of args) if (typeof n === 'number' && !Number.isFinite(n)) throw new Error(`${String(name)}(${n})`);
              return { addColorStop: () => undefined };
            },
      set: (_, name, value) => {
        settings.set(String(name), (settings.get(String(name)) ?? new Set()).add(value));
        return true;
      },
    },
  ) as unknown as Ctx;
  const count = (name: string) => calls.filter((c) => c === name).length;
  return { ctx, count, settings };
}

describe('painting', () => {
  let pane: Glass;
  /** The second canvas, which holds the pane as the older blows left it. */
  let settled: ReturnType<typeof recorder>;

  beforeEach(() => {
    pane = breakGlass(390, 844, 4);
    settled = recorder();
    vi.stubGlobal('OffscreenCanvas', class {
      getContext = () => settled.ctx;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('draws whole glass before the first blow, and lines after it', () => {
    const { ctx, count } = recorder();
    paintWhole(ctx, pane);
    expect(count('fillRect')).toBe(1);
    expect(count('stroke')).toBe(0);
    paintCracks(ctx, pane, 0, 0.1);
    expect(count('stroke')).toBeGreaterThan(0);
  });

  it('draws the cracks of older blows once, not again in every frame', () => {
    const { ctx } = recorder();
    paintCracks(ctx, pane, 0, 0.1);
    expect(settled.count('stroke')).toBe(0);
    paintCracks(ctx, pane, 1, 0);
    const once = settled.count('stroke');
    expect(once).toBeGreaterThan(0);
    paintCracks(ctx, pane, 1, 0.1);
    expect(settled.count('stroke')).toBe(once);
  });

  it('says when nothing moves any more, so that the page is free until the next blow', () => {
    const { ctx } = recorder();
    expect(paintCracks(ctx, pane, 0, 0.1)).toBe(true);
    expect(paintCracks(ctx, pane, 0, CHIP_SECONDS)).toBe(false);
    expect(paintCracks(ctx, pane, 1, Infinity)).toBe(false);
  });

  it('says when the last piece is gone', () => {
    const { ctx, count } = recorder();
    expect(paintFall(ctx, pane, LOOSE_SECONDS)).toBe(true);
    expect(paintFall(ctx, pane, BREAK_SECONDS / 2)).toBe(true);
    expect(paintFall(ctx, pane, BREAK_SECONDS)).toBe(false);
    expect(count('save')).toBe(count('restore'));
  });

  it('uses no blur and no additive light, and cuts the gaps clear', () => {
    const { ctx, settings } = recorder();
    for (let blow = 0; blow < BLOWS; blow++) paintCracks(ctx, pane, blow, 0.1);
    for (const seconds of [LOOSE_SECONDS, 0.6, 1]) paintFall(ctx, pane, seconds);
    for (const name of ['shadowBlur', 'filter']) expect(settings.has(name)).toBe(false);
    expect(settings.get('globalCompositeOperation')).toEqual(new Set(['destination-out', 'source-over']));
  });
});
