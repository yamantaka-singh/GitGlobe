import * as THREE from 'three';

import { sceneIndex } from '../globe/Scene';
import { useGlobeStore } from '../store/useGlobeStore';
import { globeCamera } from './Rig';

/** Every "take me there" on the map: the menu, and the names on the ground. */

const direction = ({ theta, phi }: { theta: number; phi: number }) => {
  const s = Math.sin(theta);
  return new THREE.Vector3(s * Math.cos(phi), Math.cos(theta), s * Math.sin(phi));
};

/** Shows one region alone. The region already showing, or -1, shows them all. */
export function goToRegion(region: number) {
  const store = useGlobeStore.getState();
  store.setTopic(-1); // closes a project as well
  if (region < 0 || region === store.activeDomain) {
    store.setActiveDomain(-1);
    void globeCamera.reset(store.reducedMotion);
    return;
  }
  store.setActiveDomain(region);
  const dirs = (sceneIndex.manifest?.clusters ?? []).filter((c) => c.domain === region).map(direction);
  if (dirs.length > 0) void globeCamera.flyToDirections(dirs, { padding: 0.35 });
}

export function goToCluster(cluster: number) {
  const c = sceneIndex.manifest?.clusters[cluster];
  if (!c) return;
  useGlobeStore.getState().setTopic(cluster);
  void globeCamera.flyToDirections([direction(c)], { padding: 0.15 });
}

export function goToProject(id: number) {
  useGlobeStore.getState().setSelected(id);
  const ref = sceneIndex.resolve(id);
  if (ref) void globeCamera.flyToDirections([ref.direction], { padding: 0.05 });
}
