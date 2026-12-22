import { useEffect, useState } from 'react';

const COPIED_MS = 2000;

/** Copies the full address of a place. Give it a `key`, so that one place's answer never shows on the next. */
export function CopyLink({ address }: { address: string }) {
  const [result, setResult] = useState<'copied' | 'refused' | null>(null);

  useEffect(() => {
    if (result !== 'copied') return;
    const timer = window.setTimeout(setResult, COPIED_MS, null);
    return () => window.clearTimeout(timer);
  }, [result]);

  const copy = async () => {
    try {
      // Not `location.href`: that one can carry whatever the visitor came in with.
      await navigator.clipboard.writeText(location.origin + address);
      setResult('copied');
    } catch {
      // Refused by the browser, or it has no clipboard for this page.
      setResult('refused');
    }
  };

  return (
    <>
      <button className="btn copy-link" onClick={copy}>
        {result === 'copied' ? 'Copied' : 'Copy link'}
      </button>
      {/* Always there, because a screen reader only reads out what changes inside it. */}
      <p className="note" role="status">
        {result === 'refused' && 'Your browser did not allow copying. Copy the link from the address bar.'}
      </p>
    </>
  );
}
