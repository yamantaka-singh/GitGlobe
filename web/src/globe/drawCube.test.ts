import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { drawCube } from './drawCube';

interface Piece {
  face: number;
  box: [number, number, number, number];
  hasMipmaps: boolean;
}

/** A renderer that only writes down what it is asked to draw. */
function recorder() {
  const pieces: Piece[] = [];
  const order: string[] = [];
  const before = new THREE.WebGLRenderTarget(4, 4);
  let current: THREE.WebGLRenderTarget | null = before;
  let face = 0;
  const gl = {
    coordinateSystem: THREE.WebGLCoordinateSystem,
    getRenderTarget: () => current,
    getActiveCubeFace: () => face,
    setRenderTarget: (target: THREE.WebGLRenderTarget | null, side = 0) => {
      current = target;
      face = side;
    },
    render: () => {
      const { scissor, scissorTest, texture, width, height } = current!;
      pieces.push({
        face,
        box: scissorTest ? [scissor.x, scissor.y, scissor.z, scissor.w] : [0, 0, width, height],
        hasMipmaps: texture.generateMipmaps,
      });
      order.push('draw');
    },
    getContext: () => ({ flush: () => order.push('flush') }),
  };
  return { gl: gl as unknown as THREE.WebGLRenderer, pieces, order, before, now: () => current };
}

const draw = (size: number, piece?: number) => {
  const r = recorder();
  const target = new THREE.WebGLCubeRenderTarget(size, { generateMipmaps: true });
  drawCube(r.gl, target, new THREE.Scene(), piece);
  return { ...r, target };
};

describe('a cube map is drawn', () => {
  it('in small pieces, each handed to the graphics chip before the next', () => {
    const { pieces, order } = draw(768);
    expect(pieces).toHaveLength(6 * 9);
    for (const { box } of pieces) expect(box[2] * box[3]).toBeLessThanOrEqual(256 * 256);
    expect(order).toEqual(pieces.flatMap(() => ['draw', 'flush']));
  });

  it('with every spot of every face covered once, also when the pieces do not fit', () => {
    const size = 600;
    const { pieces } = draw(size);
    for (let face = 0; face < 6; face++) {
      const boxes = pieces.filter((p) => p.face === face).map((p) => p.box);
      expect(boxes.reduce((sum, [, , w, h]) => sum + w * h, 0)).toBe(size * size);
      expect(new Set(boxes.map(([x, y]) => `${x},${y}`)).size).toBe(boxes.length);
      for (const [x, y, w, h] of boxes) expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(size);
    }
  });

  it('with its mipmaps made once, after the last piece', () => {
    const { pieces, target } = draw(512);
    expect(pieces.map((p) => p.hasMipmaps)).toEqual(pieces.map((_, i) => i === pieces.length - 1));
    expect(target.texture.generateMipmaps).toBe(true);
  });

  it('a face at a time where the pieces would cost more than they save', () => {
    expect(draw(768, 768).pieces).toHaveLength(6);
  });

  it('and leaves the renderer and the target as they were', () => {
    const { target, before, now } = draw(512);
    expect(now()).toBe(before);
    expect(target.scissorTest).toBe(false);
  });
});
