/**
 * The letters beside the planet, which is the O of the word. They are drawn, so that they
 * do not wait for the typeface: lines 17 units thick, 100 units high, after Poppins.
 */
export interface Letter {
  name: string;
  width: number;
  path: string;
}

export const LETTERS: readonly Letter[] = [
  { name: 'G', width: 101, path: 'M80.5 22.5A41.5 41.5 0 1 0 91.5 52H54' },
  { name: 'L', width: 58, path: 'M8.5 0V91.5H58' },
  { name: 'B', width: 71, path: 'M8.5 0V100M8.5 8.5H37A20 20 0 0 1 37 48.5H8.5M8.5 48.5H41A21.5 21.5 0 0 1 41 91.5H8.5' },
  { name: 'E', width: 62, path: 'M8.5 0V100M8.5 8.5H61M8.5 49.5H55M8.5 91.5H62' },
];
