/**
 * Writes a gzip copy beside each `.bin` in `dist/tiles`, after `vite build`. The
 * host does not compress `.bin` files, and the page can unpack them itself.
 *
 *     npx tsx scripts/pack-tiles.ts [--dir dir]
 */

import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Returns the number of files written. */
export function packTiles(dir: string): number {
  const files = readdirSync(dir).filter((name) => name.endsWith('.bin'));
  if (files.length === 0) throw new Error(`${dir} holds no .bin files.`);
  for (const name of files) {
    writeFileSync(join(dir, `${name}.gz`), gzipSync(readFileSync(join(dir, name)), { level: 9 }));
  }
  return files.length;
}

function main(): void {
  try {
    const { values } = parseArgs({
      options: { dir: { type: 'string', default: resolve(HERE, '../dist/tiles') } },
    });
    console.log(`Packed ${packTiles(values.dir)} files in ${values.dir}`);
  } catch (error) {
    console.error(`pack-tiles: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
