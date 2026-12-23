import { useEffect, useLayoutEffect, useState } from 'react';

import { useGlobeStore } from '../store/useGlobeStore';
import { light, lightingTime } from './light';
import { coverMap, fadePoster, picturesReady, posterOf } from './poster';
import { remember, standStill } from './seen';
import { BANG_MS, play, SHOW_MS } from './show';
import { watchLoad } from './watch';
import { wordOf } from './word';

/**
 * GLOBE stands in the dark from the first moment (`index.html`), and nothing of it is lit.
 * The letters light up in their order, the O flickers, shakes, falls in on itself and bursts,
 * and the planet shoots out of it and comes forward into the first screen.
 *
 * None of that is the map. It is a word and a few pictures, so it starts at once and nothing
 * makes it stutter. The code and the data come in meanwhile, and the map is made when the
 * picture of the planet stands still: `Page`. A browser sees this once: `seen.ts`.
 */
export function LoadingScreen() {
  const isWord = useGlobeStore((s) => s.stage === 'word');

  useLayoutEffect(() => {
    const { setStage } = useGlobeStore.getState();
    const word = wordOf();
    const lights = light(word, lightingTime(performance.now()));
    let isStopped = false;
    let takeBack = () => {};
    const timers: number[] = [];
    const after = (ms: number, then: () => void) => void timers.push(window.setTimeout(then, ms));

    const start = () => {
      if (isStopped) return;
      coverMap();
      takeBack = play(word, posterOf());
      setStage('show');
      after(BANG_MS, remember);
      after(SHOW_MS, () => {
        // First the place where everything ends, and then away with what led there.
        standStill();
        setStage('still');
      });
    };
    after(lights.lasts, () => void picturesReady().then(start));

    return () => {
      isStopped = true;
      for (const timer of timers) window.clearTimeout(timer);
      takeBack();
      lights.stop();
    };
  }, []);

  return (
    <div className={`loading__tag ${isWord ? '' : 'loading__tag--off'}`}>
      <p role="status">Loading the map</p>
    </div>
  );
}

/**
 * Has the map made, and puts it in the place of the picture once it is calm and the picture
 * stands. Nobody is to see it happen.
 */
export function Handover() {
  const isStill = useGlobeStore((s) => s.stage === 'still');
  const [isMade, setIsMade] = useState(false);

  useEffect(() => watchLoad(() => setIsMade(true)), []);

  useEffect(() => {
    if (!isStill || !isMade) return;
    const { setRevealed, setSettled, wantsMap } = useGlobeStore.getState();
    setRevealed(true);
    const timer = window.setTimeout(setSettled, fadePoster(wantsMap));
    return () => window.clearTimeout(timer);
  }, [isStill, isMade]);

  return null;
}
