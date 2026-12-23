import { download } from '../data/download';
import { tileUrl } from '../tile/files';
import { decodeGraph, type RepoGraph } from './format';

export async function fetchGraph(file: string, layoutVersion: number, signal?: AbortSignal): Promise<RepoGraph> {
  const graph = decodeGraph(
    await download(tileUrl(file), { signal, packed: import.meta.env.PROD }),
  );
  if (graph.layoutVersion !== layoutVersion) {
    throw new Error(
      `${file} is layout v${graph.layoutVersion} but the manifest is v${layoutVersion}. Regenerate the world.`,
    );
  }
  return graph;
}
