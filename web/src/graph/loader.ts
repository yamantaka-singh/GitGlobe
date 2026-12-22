import { download } from '../data/download';
import { decodeGraph, type RepoGraph } from './format';

const TILE_ROOT = `${import.meta.env.BASE_URL}tiles/`;

export async function fetchGraph(file: string, layoutVersion: number, signal?: AbortSignal): Promise<RepoGraph> {
  const graph = decodeGraph(
    await download(`${TILE_ROOT}${file}`, { signal, packed: import.meta.env.PROD }),
  );
  if (graph.layoutVersion !== layoutVersion) {
    throw new Error(
      `${file} is layout v${graph.layoutVersion} but the manifest is v${layoutVersion}. Regenerate the world.`,
    );
  }
  return graph;
}
