import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { goToCluster, goToProject, goToRegion } from '../camera/goTo';
import { sceneIndex } from '../globe/Scene';
import { clearNames, registerNames } from '../repo/names';
import { useGlobeStore } from '../store/useGlobeStore';
import type { TileManifest } from '../tile/loader';
import { type Place, projectAsked, readAddress, titleOf, writeAddress } from './address';
import { followAddress } from './followAddress';

// The scene and the camera need a browser. What they are asked to do is enough here.
const camera = vi.hoisted(() => ({ flyToDirections: vi.fn(), reset: vi.fn() }));
vi.mock('../camera/Rig', () => ({ globeCamera: camera }));
vi.mock('../globe/Scene', () => ({ sceneIndex: { manifest: null, resolve: () => null } }));

const manifestOf = (...labels: string[]) =>
  ({
    clusters: labels.map((label, id) => ({ id, label, domain: 0, theta: 1, phi: id })),
  }) as unknown as TileManifest;

const NAMES = ['react/react', 'Vuejs/Core', 'vuejs/core', undefined, 'o.w_n-er/re.po_-1'];
const MAP = manifestOf('Kubernetes', 'cluster-1', 'C++ and Compilers', '日本語', 'Node.js', 'Node JS');

const readJson = <T>(file: string) =>
  JSON.parse(readFileSync(new URL(`../../public/tiles/${file}`, import.meta.url), 'utf8')) as T;

describe('readAddress', () => {
  it.each<[string, Place]>([
    ['?project=react/react', { kind: 'project', id: 0 }],
    ['?project=react%2Freact', { kind: 'project', id: 0 }],
    ['?project=REACT/React', { kind: 'project', id: 0 }],
    ['?project=vuejs/core', { kind: 'project', id: 2 }], // the exact one, though another comes first
    ['?project=VUEJS/CORE', { kind: 'project', id: 1 }],
    ['?utm_source=x&project=react/react', { kind: 'project', id: 0 }],
    ['?topic=kubernetes', { kind: 'topic', cluster: 0 }],
    ['?topic=c-plus-plus-and-compilers', { kind: 'topic', cluster: 2 }],
  ])('finds the place in %s', (search, place) => {
    expect(readAddress(search, NAMES, MAP)).toEqual(place);
  });

  it.each([
    [''],
    ['?'],
    ['?project='],
    ['?project'],
    ['?project=no/such'],
    ['?project=react'],
    ['?project=undefined'],
    ['?project=%3Cscript%3E'],
    ['?project=%zz'],
    ['?project=react/react&project=react/react'],
    ['?project=react/react&topic=kubernetes'],
    ['?PROJECT=react/react'],
    ['?project=' + 'a'.repeat(100_000)],
    ['?topic='],
    ['?topic=Kubernetes'],
    ['?topic=cluster-1'],
    ['?topic=no-such'],
    ['?topic=0'],
    ['?topic=constructor'],
  ])('ignores %.60s', (search) => {
    expect(readAddress(search, NAMES, MAP)).toBeNull();
  });

  it('finds nothing before the map is here', () => {
    expect(readAddress('?topic=kubernetes', [], null)).toBeNull();
    expect(readAddress('?project=react/react', [], null)).toBeNull();
  });
});

describe('writeAddress', () => {
  it.each<[Place, string]>([
    [null, ''],
    [{ kind: 'project', id: 0 }, '/?project=react/react'],
    [{ kind: 'project', id: 4 }, '/?project=o.w_n-er/re.po_-1'],
    [{ kind: 'topic', cluster: 0 }, '/?topic=kubernetes'],
    [{ kind: 'topic', cluster: 2 }, '/?topic=c-plus-plus-and-compilers'],
    // Places without an address of their own.
    [{ kind: 'project', id: 3 }, ''],
    [{ kind: 'project', id: 99 }, ''],
    [{ kind: 'topic', cluster: 1 }, ''],
    [{ kind: 'topic', cluster: 3 }, ''],
    [{ kind: 'topic', cluster: 5 }, ''],
    [{ kind: 'topic', cluster: 99 }, ''],
  ])('writes %j as "%s"', (place, address) => {
    expect(writeAddress(place, NAMES, MAP)).toBe(address);
  });

  it('keeps a hostile name inside its own value', () => {
    const names = ['a&topic=x#"<b>/c d'];
    const address = writeAddress({ kind: 'project', id: 0 }, names, MAP);
    expect(address).toBe('/?project=a%26topic%3Dx%23%22%3Cb%3E/c%20d');
    expect(readAddress(address, names, MAP)).toEqual({ kind: 'project', id: 0 });
  });
});

describe('titleOf', () => {
  it.each<[Place, string | null]>([
    [null, null],
    [{ kind: 'project', id: 0 }, 'react/react | GitGlobe'],
    [{ kind: 'topic', cluster: 0 }, 'Kubernetes neighbourhood | GitGlobe'],
    [{ kind: 'project', id: 3 }, null],
    [{ kind: 'topic', cluster: 1 }, null],
  ])('calls %j "%s"', (place, title) => {
    expect(titleOf(place, NAMES, MAP)).toBe(title);
  });
});

describe('on the real map', () => {
  const manifest = readJson<TileManifest>('manifest.json');
  const names = [0, 1, 2].flatMap((band) => readJson<string[]>(`names-${band}.json`));

  it('brings every named topic back to itself', () => {
    const named = manifest.clusters.flatMap((c, cluster) => (/^cluster-\d+$/.test(c.label) ? [] : [cluster]));
    expect(named.length).toBe(381);
    expect(writeAddress({ kind: 'topic', cluster: 196 }, names, manifest)).toBe('/?topic=kubernetes');
    for (const cluster of named) {
      const place: Place = { kind: 'topic', cluster };
      expect(readAddress(writeAddress(place, names, manifest), names, manifest)).toEqual(place);
    }
  });

  it('brings a sample of projects back to themselves', () => {
    expect(names.length).toBe(198_731);
    for (let id = 0; id < names.length; id += 997) {
      const place: Place = { kind: 'project', id };
      expect(writeAddress(place, names, manifest)).toBe(`/?project=${names[id]}`);
      expect(readAddress(writeAddress(place, names, manifest), names, manifest)).toEqual(place);
    }
  });
});

describe('the open place in the store', () => {
  const store = useGlobeStore.getState;

  it('changes topic and project in one update', () => {
    useGlobeStore.setState({ selectedId: 7, topic: -1 });
    const seen: [number, number][] = [];
    const stop = useGlobeStore.subscribe((s) => seen.push([s.selectedId, s.topic]));
    store().setTopic(4);
    store().setSelected(8);
    stop();
    expect(seen).toEqual([[-1, 4], [8, -1]]);
  });

  it('keeps the topic when there was no project to close', () => {
    store().setTopic(4);
    store().setSelected(-1);
    expect(store().topic).toBe(4);
  });
});

describe('followAddress', () => {
  const HOME = 'GitGlobe: a map of open-source projects';
  const TOPIC_0 = [[new THREE.Vector3(Math.sin(1), Math.cos(1), 0)], { padding: 0.15 }];
  let entries: string[];
  let at: number;
  let stop: () => void;
  const store = useGlobeStore.getState;

  const travel = (by: number) => {
    at += by;
    window.dispatchEvent(new Event('popstate'));
  };
  const visit = (search: string) => {
    entries = [`/${search}`];
    at = 0;
    stop = followAddress();
  };

  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', { title: HOME });
    vi.stubGlobal('location', {
      get pathname() {
        return '/';
      },
      get search() {
        return entries[at].slice(1);
      },
    });
    vi.stubGlobal('history', {
      pushState: (_: unknown, __: string, url: string) => {
        entries = [...entries.slice(0, at + 1), url];
        at++;
      },
      replaceState: (_: unknown, __: string, url: string) => {
        entries = entries.map((entry, i) => (i === at ? url : entry));
      },
    });
    sceneIndex.manifest = MAP;
    clearNames();
    registerNames(0, ['react/react', 'vuejs/core', 'sveltejs/svelte']);
    useGlobeStore.setState(useGlobeStore.getInitialState(), true);
    vi.clearAllMocks();
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
  });

  it('adds one entry for each opening, and one for going home', () => {
    visit('');
    store().setRevealed(true);
    goToProject(0);
    expect(document.title).toBe('react/react | GitGlobe');
    goToProject(0);
    goToCluster(0);
    expect(document.title).toBe('Kubernetes neighbourhood | GitGlobe');
    goToProject(1);
    goToRegion(0);
    expect(document.title).toBe(HOME);
    goToRegion(-1);
    expect(entries).toEqual([
      '/',
      '/?project=react/react',
      '/?topic=kubernetes',
      '/?project=vuejs/core',
      '/',
    ]);
  });

  it('shows the place of each entry on Back and Forward, and adds none', () => {
    visit('');
    store().setRevealed(true);
    store().setEntered(true);
    goToProject(0);
    goToCluster(0);
    goToProject(1);
    const before = [...entries];

    travel(-1);
    expect([store().topic, store().selectedId, document.title]).toEqual([0, -1, 'Kubernetes neighbourhood | GitGlobe']);
    travel(-1);
    expect([store().topic, store().selectedId, document.title]).toEqual([-1, 0, 'react/react | GitGlobe']);
    travel(-1);
    expect([store().topic, store().selectedId, document.title]).toEqual([-1, -1, HOME]);
    travel(3);
    expect([store().topic, store().selectedId, document.title]).toEqual([-1, 1, 'vuejs/core | GitGlobe']);
    expect(entries).toEqual(before);
  });

  it('ends no flight in the place that was left', () => {
    visit('');
    store().setRevealed(true);
    store().setEntered(true);
    goToCluster(0);
    goToProject(0); // not on this device's map, so there is nothing to fly to
    travel(-1);
    expect(camera.flyToDirections.mock.lastCall).toEqual(TOPIC_0);
    camera.reset.mockClear();
    travel(1);
    expect(camera.reset).toHaveBeenCalledTimes(1);
    travel(-2);
    expect(camera.reset).toHaveBeenCalledTimes(2);
  });

  it('shows every region again when it follows an address', () => {
    visit('');
    store().setRevealed(true);
    goToProject(0);
    goToRegion(0);
    expect(store().activeDomain).toBe(0);
    travel(-1);
    expect([store().selectedId, store().activeDomain]).toEqual([0, -1]);
  });

  it('waits for the planet to come forward, then skips the first screen in the same step', () => {
    visit('?topic=kubernetes');
    expect([store().entered, store().topic]).toEqual([false, -1]);
    store().setRevealed(true);
    expect([store().entered, store().topic, document.title]).toEqual([true, 0, 'Kubernetes neighbourhood | GitGlobe']);
    expect(camera.flyToDirections.mock.calls).toEqual([TOPIC_0]);
    expect(entries).toEqual(['/?topic=kubernetes']);
  });

  it('opens after "Try again" as well', () => {
    visit('?project=vuejs/core');
    store().setLoadError('no network');
    store().retryLoad();
    expect(store().entered).toBe(false);
    store().setRevealed(true);
    expect([store().entered, store().selectedId]).toEqual([true, 1]);
  });

  it('corrects the case of a name without a new entry', () => {
    visit('?project=REACT/React&utm_source=x');
    store().setRevealed(true);
    expect(store().selectedId).toBe(0);
    expect(entries).toEqual(['/?project=react/react']);
  });

  it('adds one entry for a project that is opened before its name arrives', () => {
    visit('');
    store().setRevealed(true);
    goToProject(0);
    goToProject(3);
    expect(entries).toEqual(['/', '/?project=react/react']);
    registerNames(3, ['denoland/deno']);
    store().addArrival();
    expect(entries).toEqual(['/', '/?project=react/react', '/?project=denoland/deno']);
  });

  it('waits for the name on Back, and does not go home in the meantime', () => {
    visit('?project=denoland/deno');
    store().setRevealed(true);
    goToProject(0);
    travel(-1);
    expect(store().selectedId).toBe(0);
    registerNames(3, ['denoland/deno']);
    store().setNamesSettled();
    expect(store().selectedId).toBe(3);
    expect(entries).toEqual(['/?project=denoland/deno', '/?project=react/react']);
  });

  it('knows which project an address asks for, whether it exists or not', () => {
    expect(projectAsked('?project=a%2Fb&utm=1')).toBe('a/b');
    for (const search of ['', '?project=', '?topic=x', '?project=a/b&project=c/d', '?project=a/b&topic=x', `?project=${'a'.repeat(201)}`]) {
      expect(projectAsked(search)).toBeNull();
    }
  });

  it('shows the first screen for an address it does not know', () => {
    visit('?project=%3Cscript%3E');
    store().setRevealed(true);
    expect([store().entered, store().selectedId, store().topic, document.title]).toEqual([false, -1, -1, HOME]);
    expect(entries).toEqual(['/?project=%3Cscript%3E']);
    expect(camera.reset).not.toHaveBeenCalled();
  });

  it('stops when told to', () => {
    visit('');
    store().setRevealed(true);
    stop();
    goToProject(0);
    entries = ['/?topic=kubernetes'];
    travel(0);
    expect(entries).toEqual(['/?topic=kubernetes']);
    expect(store().selectedId).toBe(0);
  });
});
