import { formatDay } from '../data/activity';

/** "between 17 Aug 2026 and 1 Oct 2026", or "on 1 Oct 2026" when it was all one day. */
export function checkedOn({ from, to }: { from: string; to: string }): string {
  return from === to ? `on ${formatDay(to)}` : `between ${formatDay(from)} and ${formatDay(to)}`;
}

/** The same, to stand alone. */
export function checkedOnly(checked: { from: string; to: string }): string {
  const text = checkedOn(checked);
  return text[0].toUpperCase() + text.slice(1);
}
