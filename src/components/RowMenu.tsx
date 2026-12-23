import { useEffect, useState, type ReactNode } from 'react';
import { pillSmNeutral } from './ui';

/**
 * A small "⋯" menu for the less common row actions (Shorten, Cancel), so the destructive one is not a loose button. The
 * list is placed with fixed coordinates from the button, so the table's rounded, clipped box never hides it; it opens
 * upwards when there is no room below, and closes on Escape, scroll or resize (the button may have moved).
 */
export function RowMenu({
  items,
  disabled,
  label = 'More actions',
  triggerClassName = pillSmNeutral,
  title,
  children = '⋯',
}: {
  items: { label: string; danger?: boolean; onSelect: () => void }[];
  disabled?: boolean;
  label?: string;
  triggerClassName?: string;
  title?: string;
  /** What the button shows; "⋯" unless given. */
  children?: ReactNode;
}) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (pos) return setPos(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const right = Math.max(8, window.innerWidth - rect.right);
    const roomBelow = window.innerHeight - rect.bottom;
    setPos(roomBelow < items.length * 36 + 16 ? { bottom: window.innerHeight - rect.top + 4, right } : { top: rect.bottom + 4, right });
  };
  return (
    <>
      <button type="button" className={triggerClassName} aria-haspopup="menu" aria-expanded={pos !== null} aria-label={label} title={title} disabled={disabled} onClick={toggle}>
        {children}
      </button>
      {pos && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setPos(null)} />
          <div role="menu" style={{ top: pos.top, bottom: pos.bottom, right: pos.right }} className="fixed z-50 min-w-40 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-[var(--paper)] ${item.danger ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}
                onClick={() => {
                  setPos(null);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
