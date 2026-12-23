/**
 * Pictures of the real planet and its sky, in `index.html`. They play the whole start and
 * stand in for the map until that is made. The browser moves a picture smoothly even while
 * the page is busy, and at a full rate where it lets a page draw only half as often, as
 * Safari does to save power.
 */
const FADE_MS = 600;
/** For someone who has asked for the map and waits. */
const QUICK_FADE_MS = 150;
/** A picture that is not here after this long is not worth the wait. */
const PATIENCE_MS = 4000;

export interface Poster {
  sky: HTMLElement;
  planet: HTMLElement;
  /** The planet with its rifts half open, and finished. They lie on the bare one. */
  rifts: HTMLElement;
  full: HTMLElement;
}

const root = (): HTMLElement | null => document.getElementById('poster');

export function posterOf(): Poster | null {
  const find = (name: string) => root()?.querySelector<HTMLElement>(`.poster__${name}`);
  const [sky, planet, rifts, full] = [find('sky'), find('planet'), find('rifts'), find('full')];
  return sky && planet && rifts && full ? { sky, planet, rifts, full } : null;
}

/** Resolves when the burst can be drawn: the bare planet and the sky. The others have more time. */
export async function picturesReady(): Promise<void> {
  const images = [...(root()?.querySelectorAll<HTMLImageElement>('.poster__sky, .poster__bare') ?? [])];
  const ready = Promise.all(images.map((image) => image.decode().catch(() => {})));
  await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))]);
}

/** Hides what lies under the pictures: from now on the map may be made there. */
export function coverMap(): void {
  root()?.classList.add('poster--on');
}

/** The map is there, in the same place and of the same size: the picture of it fades. Returns for how long. */
export function fadePoster(isAwaited: boolean): number {
  const ms = isAwaited ? QUICK_FADE_MS : FADE_MS;
  const el = root();
  if (el) el.style.transitionDuration = `${ms}ms`;
  el?.classList.add('poster--off');
  return ms;
}

/** Takes it away at once, for a device that has no map. */
export function hidePoster(): void {
  const el = root();
  if (el) el.hidden = true;
}
