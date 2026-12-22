interface Box {
  width: number;
  height: number;
}

export interface Sheet extends Box {
  /** Where each box goes, in the order in which they were given. */
  places: readonly { x: number; y: number }[];
}

/** Lays boxes out on a sheet about `width` wide: in rows, the tallest first, so that little is wasted. */
export function pack(boxes: readonly Box[], width: number): Sheet {
  const wide = Math.max(width, ...boxes.map((b) => b.width));
  const places = boxes.map(() => ({ x: 0, y: 0 }));
  let x = 0;
  let y = 0;
  let row = 0;
  for (const i of boxes.map((_, n) => n).sort((a, b) => boxes[b]!.height - boxes[a]!.height)) {
    const box = boxes[i]!;
    if (x + box.width > wide) {
      x = 0;
      y += row;
      row = 0;
    }
    places[i] = { x, y };
    x += box.width;
    row = Math.max(row, box.height);
  }
  return { width: wide, height: y + row, places };
}
