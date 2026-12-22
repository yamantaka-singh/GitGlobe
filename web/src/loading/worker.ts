import { play, type Player, type Signals, type Size } from './play';

/**
 * Plays the glass away from the page. While the map loads, the page stops for up to a
 * third of a second at a time to unpack it and to make the planet. In here, the hammer
 * does not notice.
 */
export type Order =
  | { canvas: OffscreenCanvas; size: Size; isStill: boolean }
  | { signals: Partial<Signals> }
  | { size: Size };

let player: Player | null = null;

self.onmessage = ({ data }: MessageEvent<Order>) => {
  if ('canvas' in data) player = play(data.canvas, data.size, data.isStill, (news) => self.postMessage(news));
  else if ('signals' in data) player?.tell(data.signals);
  else player?.resize(data.size);
};
