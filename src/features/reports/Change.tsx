/** A small coloured arrow beside a figure: how far it moved from the period before. Nothing when it did not move. */
export function Change({ now, before, suffix = '' }: { now: number; before: number | null; suffix?: string }) {
  if (before == null || now === before) return null;
  const up = now > before;
  return (
    <span className="ml-1.5 whitespace-nowrap text-xs font-semibold" style={{ color: up ? 'var(--moss)' : 'var(--rust)' }}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'up' : 'down'}</span> {Math.abs(now - before)}
      {suffix}
    </span>
  );
}
