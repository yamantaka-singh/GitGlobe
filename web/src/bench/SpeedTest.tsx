import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useGlobeStore } from '../store/useGlobeStore';

function useFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const tick = () => {
      frames++;
      const now = performance.now();
      if (now - last >= 500) {
        setFps((frames / (now - last)) * 1000);
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

/** The frame rate and the speed test, in Stats. For `npm run dev` only: a visitor has no use for them. */
export function SpeedTest() {
  const fps = useFps();
  const { totalPoints, tier, benchRunning, latest } = useGlobeStore(
    useShallow((s) => ({
      totalPoints: s.totalPoints,
      tier: s.tier,
      benchRunning: s.benchRunning,
      latest: s.benchResults[0],
    })),
  );
  return (
    <>
      <p className="note">
        {fps.toFixed(0)} frames per second, device tier {tier}
      </p>
      <button
        className="btn"
        disabled={benchRunning || totalPoints === 0}
        onClick={() => useGlobeStore.getState().setBenchRunning(true)}
      >
        {benchRunning ? 'Measuring for 12 seconds' : 'Run speed test'}
      </button>
      {latest && (
        <p className="note" role="status">
          <strong className={latest.passed ? 'is-good' : 'is-bad'}>{latest.passed ? 'Passed' : 'Failed'}</strong>
          : {latest.dropped} of {latest.sampled} frames dropped ({(latest.dropRatio * 100).toFixed(2)}%), slowest{' '}
          {latest.worst.toFixed(0)} ms on a {latest.refreshHz.toFixed(0)} Hz display. {latest.headroom}× headroom,{' '}
          {latest.drawCalls} draw calls, {(latest.triangles / 1000).toFixed(0)}k triangles. The limit is 1% dropped
          and no frame over 100 ms.
        </p>
      )}
    </>
  );
}
