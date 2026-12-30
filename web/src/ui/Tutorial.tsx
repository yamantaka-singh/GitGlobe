import { useEffect, useState } from 'react';
import { useGlobeStore } from '../store/useGlobeStore';

/**
 * First-run walkthrough.
 *
 * Nothing about a globe of 198,731 dots explains itself: the domain strip, the
 * fact that position means capability, and that a tap opens a real repository
 * are all invisible until someone says so.
 *
 * Two rules from the brief, both about not being annoying:
 *  - it must be skippable at any point;
 *  - it must never appear unbidden on a return visit. Seen-ness is persisted,
 *    and after that the only way back in is "Help" in the topbar.
 */
const SEEN_KEY = 'gitglobe.tutorialSeen';

/** localStorage throws in Safari private mode — never let that break the app. */
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: the tutorial simply shows again next time */
  }
}

export function hasSeenTutorial() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    // Unreadable storage is treated as "already seen": showing the walkthrough
    // on every single load is far more irritating than never showing it.
    return true;
  }
}

const STEPS = [
  {
    title: 'Neighbours do similar work',
    body: 'Every dot is a project, placed by what it does. Projects that solve the same problem sit together.',
  },
  {
    title: 'Move around',
    body: 'Drag to turn the globe. Scroll or pinch to zoom.',
  },
  {
    title: 'Open a project',
    body: 'Pick a dot to read what it does and see which projects depend on it. Pick one of those to travel there.',
  },
  {
    title: 'Narrow it down',
    body: 'Pick a region by its name on the globe or in the menu. In search, "Beginner friendly only" keeps active, licensed projects with a contributing guide and open unassigned good first issues.',
  },
];

export function Tutorial() {
  const entered = useGlobeStore((s) => s.entered);
  const open = useGlobeStore((s) => s.tutorialOpen);
  const setOpen = useGlobeStore((s) => s.setTutorialOpen);
  const [step, setStep] = useState(0);

  // Auto-open once, and only for someone who has never seen it. Waiting for
  // `entered` keeps it from stacking on top of the intro. Someone who came for one
  // place, by its address, sees that place first: on a phone this would cover it.
  useEffect(() => {
    const { selectedId, topic } = useGlobeStore.getState();
    const cameForPlace = selectedId >= 0 || topic >= 0;
    if (entered && !cameForPlace && !hasSeenTutorial()) setOpen(true);
  }, [entered, setOpen]);

  const close = () => {
    markSeen();
    setOpen(false);
    setStep(0);
  };

  // Escape closes, matching every other dismissible surface here.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  return (
    <div className="tutorial card" role="dialog" aria-modal="false" aria-label="How GitGlobe works">
      <h2>{s.title}</h2>
      <p>{s.body}</p>

      <div className="tutorial__actions">
        <span className="muted">
          {step + 1} of {STEPS.length}
        </span>
        {!last && (
          <button className="btn" onClick={close}>
            Skip
          </button>
        )}
        {step > 0 && (
          <button className="btn" onClick={() => setStep((i) => i - 1)}>
            Back
          </button>
        )}
        <button className="btn btn--primary" onClick={() => (last ? close() : setStep((i) => i + 1))}>
          {last ? 'Done' : 'Next'}
        </button>
      </div>
    </div>
  );
}
