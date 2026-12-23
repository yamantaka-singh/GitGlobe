import { globeCamera } from '../camera/Rig';
import { goToCluster, goToProject, goToRegion } from '../camera/goTo';
import { sceneIndex } from '../globe/Scene';
import { allNames } from '../repo/names';
import { useGlobeStore } from '../store/useGlobeStore';
import { projectAsked, readAddress, titleOf, writeAddress, type Place } from './address';

/**
 * Keeps the address bar and the map on the same place. Returns what stops it.
 *
 * A place opened on the map gets a history entry. A place opened from the address
 * gets none: `shown` already holds it when the store reports the change.
 */
export function followAddress(): () => void {
  const homeTitle = document.title;
  let shown = '';
  /** The address asks for a project whose name may still be on its way. */
  let isEarly = false;

  const show = (place: Place, address: string) => {
    shown = address;
    document.title = titleOf(place, allNames(), sceneIndex.manifest) ?? homeTitle;
  };

  /** The map moved: the address follows. */
  const write = () => {
    const place = openPlace();
    const address = writeAddress(place, allNames(), sceneIndex.manifest);
    // Its name is still on its way. An entry for "nothing open" now would be one too many.
    if (place?.kind === 'project' && address === '' && !useGlobeStore.getState().namesSettled) return;
    if (address === shown) return;
    isEarly = false;
    history.pushState(null, '', address || '/');
    show(place, address);
  };

  /** The address moved, or the map has just arrived: the map follows. */
  const read = () => {
    // Until the picture of the planet is gone, a moving map would show beside it. It is read again then.
    if (!useGlobeStore.getState().settled) return;
    const place = readAddress(location.search, allNames(), sceneIndex.manifest);
    isEarly = place === null && projectAsked(location.search) !== null && !useGlobeStore.getState().namesSettled;
    if (isEarly) return;
    const address = writeAddress(place, allNames(), sceneIndex.manifest);
    if (address === shown) return;
    show(place, address);
    if (address && address !== location.pathname + location.search) history.replaceState(null, '', address);
    open(place);
  };

  const unsubscribe = useGlobeStore.subscribe((state, prev) => {
    if (state.settled && !prev.settled) read();
    else if (isEarly && state.namesSettled) read();
    else if (state.selectedId !== prev.selectedId || state.topic !== prev.topic) write();
    // A project opened before its name arrived gets its address now, unless the visitor has gone Back since.
    else if (state.arrivals !== prev.arrivals && !isEarly) write();
  });
  window.addEventListener('popstate', read);
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', read);
  };
}

function openPlace(): Place {
  const { selectedId, topic } = useGlobeStore.getState();
  if (selectedId >= 0) return { kind: 'project', id: selectedId };
  return topic >= 0 ? { kind: 'topic', cluster: topic } : null;
}

/** Every branch sends the camera somewhere, or the last flight would end in a place that was left. */
function open(place: Place) {
  const store = useGlobeStore.getState();
  if (place === null) {
    goToRegion(-1);
    return;
  }
  store.setEntered(true);
  // An address does not say which region was chosen, and that one may leave the place dark.
  store.setActiveDomain(-1);
  if (place.kind === 'topic') {
    goToCluster(place.cluster);
    return;
  }
  goToProject(place.id);
  // This device does not draw every project.
  if (!sceneIndex.resolve(place.id)) void globeCamera.reset(store.reducedMotion);
}
