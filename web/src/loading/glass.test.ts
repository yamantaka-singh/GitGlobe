import { describe, expect, it } from 'vitest';

import { seeded } from '../globe/seeded';
import { BREAK_SECONDS, breakGlass, easeShown, type Glass, type Pace, type Point, shardPose, UNCRACKED } from './glass';
import { paintCracks, paintShards } from './paint';

const SIZES = [
  [320, 568],
  [390, 844],
  [844, 390],
  [1440, 900],
  [2560, 1080],
  [3440, 600],
  [300, 2000],
] as const;
const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

const panes = SIZES.flatMap(([width, height]) =>
  SEEDS.map((seed) => ({ width, height, seed, glass: breakGlass(width, height, seed) })),
);

const key = (p: Point) => `${p.x},${p.y}`;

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
    expect(breakGlass(390, 844, 5).impact).not.toEqual(breakGlass(390, 844, 6).impact);
  });

  it('makes a pane of 30 to 80 shards', () => {
    for (const { glass } of panes) {
      expect(glass.shards.length).toBeGreaterThanOrEqual(30);
      expect(glass.shards.length).toBeLessThanOrEqual(80);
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
            rim += Math.hypot(a.x - b.x, a.y - b.y);
            return;
          }
          const edge = [key(a), key(b)].sort().join(' ');
          uses.set(edge, (uses.get(edge) ?? 0) + 1);
        });
      }
      expect([...new Set(uses.values())]).toEqual([2]);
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

  it('cracks to all four corners of the pane', () => {
    for (const { glass, width, height } of panes) {
      const ends = new Set(glass.cracks.map((c) => key(c.to)));
      for (const corner of ['0,0', `${width},0`, `0,${height}`, `${width},${height}`]) expect(ends).toContain(corner);
    }
  });

  it('starts every crack at the impact, or where a finished crack ends', () => {
    for (const { glass } of panes) {
      for (const crack of glass.cracks) {
        const fromImpact = key(crack.from) === key(glass.impact);
        const fromCrack = glass.cracks.some((c) => key(c.to) === key(crack.from) && c.end <= crack.start);
        expect(fromImpact || fromCrack).toBe(true);
      }
    }
  });

  it('shows no crack at 0 and every crack whole at 1', () => {
    for (const { glass } of panes) {
      for (const crack of glass.cracks) {
        expect(crack.start).toBeGreaterThanOrEqual(0);
        expect(crack.end).toBeGreaterThan(crack.start);
        expect(crack.end).toBeLessThanOrEqual(1);
      }
      // Something is still growing at 90%, and something already at 5%.
      expect(Math.max(...glass.cracks.map((c) => c.end))).toBeGreaterThan(0.9);
      expect(Math.min(...glass.cracks.map((c) => c.start))).toBeLessThan(0.05);
    }
  });

  it('keeps fine cracks inside their own shard', () => {
    for (const { glass } of panes) {
      for (const shard of glass.shards) {
        for (const { to } of shard.flaws) expect(holds(shard.corners, to.x, to.y)).toBe(true);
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

describe('easeShown', () => {
  const FRAME = 1 / 60;

  /** Runs frames of `delta` seconds and gives every state along the way. */
  const run = (target: number, frames: number, delta = FRAME) => {
    const states: Pace[] = [UNCRACKED];
    for (let i = 0; i < frames; i++) states.push(easeShown(states[states.length - 1]!, target, delta));
    return states;
  };
  const midway = () => run(1, 100).at(-1)!;

  it('shows whole glass for a moment, then takes 2.5 to 3 seconds at the fastest', () => {
    const states = run(1, 300);
    const first = states.findIndex((s) => s.shown > 0) * FRAME;
    const full = states.findIndex((s) => s.shown === 1) * FRAME;
    expect(first).toBeGreaterThan(0.25);
    expect(first).toBeLessThan(0.6);
    expect(full - first).toBeGreaterThanOrEqual(2.5);
    expect(full - first).toBeLessThanOrEqual(3);
  });

  it('starts from rest, never jumps, and slows down before it stops', () => {
    const states = run(1, 300);
    const moves = states.slice(1).map((s, i) => s.shown - states[i]!.shown).filter((d) => d > 0);
    expect(moves[0]).toBeLessThan(0.0005);
    expect(moves.at(-1)).toBeLessThan(0.0015);
    expect(Math.max(...moves)).toBeLessThan(0.01);
    moves.slice(1).forEach((d, i) => expect(Math.abs(d - moves[i]!)).toBeLessThan(0.0005));
  });

  it('moves evenly when the bytes arrive in bursts', () => {
    const bursts = [0, 0.04, 0.35, 0.36, 0.8, 0.81, 0.99];
    let pace = UNCRACKED;
    let move = 0;
    for (let i = 0; i < 600; i++) {
      const next = easeShown(pace, bursts[Math.floor(i / 60)] ?? 1, FRAME);
      expect(Math.abs(next.shown - pace.shown - move)).toBeLessThan(0.0005);
      move = next.shown - pace.shown;
      pace = next;
    }
    expect(pace.shown).toBe(1);
  });

  it('never falls and never passes the target, whatever the target does', () => {
    const random = seeded(3);
    let pace = UNCRACKED;
    for (let i = 0; i < 4000; i++) {
      const target = random();
      const next = easeShown(pace, target, random() * 0.2);
      expect(next.shown).toBeGreaterThanOrEqual(pace.shown);
      expect(next.shown).toBeLessThanOrEqual(Math.max(pace.shown, target));
      pace = next;
    }
    expect(pace.shown).toBeGreaterThan(0.5);
  });

  it('holds still when the target falls back or is not a number, or a clock goes back', () => {
    const pace = midway();
    expect(pace.shown).toBeGreaterThan(0.2);
    expect(easeShown(pace, 0.01, FRAME).shown).toBe(pace.shown);
    expect(easeShown(pace, NaN, FRAME).shown).toBe(pace.shown);
    expect(easeShown(pace, 1, -1).shown).toBe(pace.shown);
  });

  it('does not show a late frame as a jump', () => {
    const pace = midway();
    const usual = easeShown(pace, 1, FRAME).shown - pace.shown;
    const late = easeShown(pace, 1, 0.5).shown - pace.shown;
    expect(usual).toBeGreaterThan(0);
    expect(late).toBeLessThan(usual * 1.5);
  });

  it('still gets there in seconds on a device where every frame is late', () => {
    const full = run(1, 60, 0.1).findIndex((s) => s.shown === 1);
    expect(full).toBeGreaterThan(0);
    expect(full * 0.1).toBeLessThan(5);
  });
});

describe('shardPose', () => {
  const glass = breakGlass(1440, 900, 11);

  it('leaves every shard in place at the moment of the break', () => {
    for (const shard of glass.shards) {
      const { x, y, turn, squash, alpha } = shardPose(shard, glass, 0);
      expect([x, y, turn].map(Math.abs)).toEqual([0, 0, 0]);
      expect([squash, alpha]).toEqual([1, 1]);
    }
  });

  it('has every shard gone at the end', () => {
    for (const { glass: pane } of panes) {
      for (const shard of pane.shards) expect(shardPose(shard, pane, BREAK_SECONDS).alpha).toBe(0);
    }
  });

  it('lets go of the shards near the impact first', () => {
    const letsGo = (distance: number) => {
      const shard = { ...glass.shards[0]!, distance };
      for (let ms = 0; ms < 3000; ms++) if (shardPose(shard, glass, ms / 1000).y !== 0) return ms;
      return Infinity;
    };
    expect(letsGo(0)).toBeLessThan(10);
    expect(letsGo(0.5)).toBeGreaterThan(letsGo(0.1) + 50);
    expect(letsGo(1)).toBeGreaterThan(letsGo(0.5) + 50);
    expect(letsGo(1)).toBeLessThan(BREAK_SECONDS * 500);
  });

  it('moves without a jump, and ends up falling', () => {
    for (const shard of glass.shards) {
      let last = shardPose(shard, glass, 0);
      for (let ms = 4; ms < BREAK_SECONDS * 1000; ms += 4) {
        const pose = shardPose(shard, glass, ms / 1000);
        expect(Math.hypot(pose.x - last.x, pose.y - last.y)).toBeLessThan(20);
        expect(Math.abs(pose.squash - last.squash)).toBeLessThan(0.1);
        expect(Math.abs(pose.alpha - last.alpha)).toBeLessThan(0.1);
        last = pose;
      }
      expect(last.y).toBeGreaterThan(300);
    }
  });
});

/** Stands in for a 2D context and writes down what is asked of it. */
function recorder() {
  const calls: string[] = [];
  const settings = new Map<string, Set<unknown>>();
  const ctx = new Proxy(
    {},
    {
      get: (_, name) => (...args: unknown[]) => {
        calls.push(String(name));
        for (const n of args) if (typeof n === 'number' && !Number.isFinite(n)) throw new Error(`${String(name)}(${n})`);
        return { addColorStop: () => undefined };
      },
      set: (_, name, value) => {
        settings.set(String(name), (settings.get(String(name)) ?? new Set()).add(value));
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  const count = (name: string) => calls.filter((c) => c === name).length;
  return { ctx, count, settings };
}

describe('painting', () => {
  const pane: Glass = breakGlass(390, 844, 4);

  it('draws whole glass at 0 and lines once it cracks', () => {
    const whole = recorder();
    paintCracks(whole.ctx, pane, 0);
    expect(whole.count('stroke')).toBe(0);
    expect(whole.count('fillRect')).toBeGreaterThan(0);

    const cracked = recorder();
    paintCracks(cracked.ctx, pane, 0.5);
    expect(cracked.count('stroke')).toBeGreaterThan(20);
  });

  it('lights the tips in the colours of the rifts while cracks grow, and not when they are done', () => {
    const growing = recorder();
    paintCracks(growing.ctx, pane, 0.5);
    expect(growing.settings.get('strokeStyle')).toContain('#ff6a1f');
    expect(growing.settings.get('strokeStyle')).toContain('#ffd27a');

    const done = recorder();
    paintCracks(done.ctx, pane, 1);
    expect(done.settings.get('strokeStyle')).not.toContain('#ff6a1f');
  });

  it('says when the last shard is gone', () => {
    const { ctx, count } = recorder();
    expect(paintShards(ctx, pane, 0)).toBe(true);
    expect(paintShards(ctx, pane, BREAK_SECONDS / 2)).toBe(true);
    expect(paintShards(ctx, pane, BREAK_SECONDS)).toBe(false);
    expect(count('save')).toBe(count('restore'));
  });

  it('uses no blur and no additive light', () => {
    const { ctx, settings } = recorder();
    paintCracks(ctx, pane, 0.5);
    paintShards(ctx, pane, 0.4);
    for (const name of ['shadowBlur', 'filter', 'globalCompositeOperation']) expect(settings.has(name)).toBe(false);
  });
});
