/**
 * A burning rift, like the borders of the lands, as a picture for CSS. It repeats
 * without a seam, and is drawn in three plain strokes: scorched ground, fire, heat.
 */

type Point = readonly [along: number, aside: number];

const LENGTH = 480;
const WIDTH = 32;

/** The way it runs, and how far it strays from its middle. Both ends are in the middle. */
const COURSE: readonly Point[] = [
  [0, 0], [14, 3], [30, -2], [38, -7], [61, -5], [70, 2], [95, 4], [103, 10], [122, 8], [140, -1], [149, -3],
  [172, 1], [181, -8], [205, -6], [216, 0], [247, 3], [256, 9], [270, 4], [292, 5], [301, -4], [327, -9], [339, -3],
  [352, -4], [368, 6], [395, 3], [404, -2], [431, 1], [440, 7], [458, 4], [480, 0],
];
/** Short cracks that leave it and cool down. */
const CRACKS: readonly (readonly Point[])[] = [
  [[66, -2], [78, -8], [84, -13]],
  [[182, -6], [172, -12], [163, -13]],
  [[299, -2], [314, 4], [320, 11]],
  [[404, -1], [414, -8], [427, -10]],
];

const middle = ([a, b]: Point, [c, d]: Point): Point => [(a + c) / 2, (b + d) / 2];

/** No quotes, brackets or ampersands are left in it, so it can stand in a style as it is. */
export function rift(direction: 'down' | 'across'): string {
  const isDown = direction === 'down';
  const at = ([along, aside]: Point): string =>
    isDown ? `${WIDTH / 2 + aside} ${along}` : `${along} ${WIDTH / 2 + aside}`;
  // Each point bends the line, and the line runs through the middles between them: molten, not sharp.
  const bends = COURSE.slice(1, -1).map((point, i) => `Q${at(point)} ${at(middle(point, COURSE[i + 2]))}`).join('');
  const course = `M${at(COURSE[0])}L${at(middle(COURSE[0], COURSE[1]))}${bends}L${at(COURSE[COURSE.length - 1])}`;
  const cracks = CRACKS.map((crack) => `M${crack.map(at).join('L')}`).join('');
  const [width, height] = isDown ? [WIDTH, LENGTH] : [LENGTH, WIDTH];
  const line = (path: string, colour: string, thick: number): string =>
    `<path d="${path}" stroke="${colour}" stroke-width="${thick}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" fill="none" stroke-linejoin="round">${
    line(cracks, '#3a1206', 4)}${line(course, '#3a1206', 9)}${line(cracks, '#b8430f', 1.2)}${
    line(course, '#ff6a1f', 4)}${line(course, '#ffd27a', 1.4)}</svg>`;
  return `url(data:image/svg+xml,${encodeURIComponent(svg)})`;
}
