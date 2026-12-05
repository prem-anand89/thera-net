/**
 * Card 1's painful-movements cell (owner, 2026-12-03): one line — the first chosen movements and "+N" — that opens a
 * menu, so a complaint stays one row and the table keeps its shape. The menu
 * is a checklist in groups (from the complaint, from the exam, common for the region) with "+ other" at the bottom.
 * The menu is drawn in a portal with fixed placement, because the segment table scrolls sideways and would clip it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import type { PainfulGroup } from '@/domain/fm/fmBridge';
import { popoverScrollAction } from './popoverScroll';

export function PainfulMovementsCell({
  segment,
  selected,
  groups,
  readOnly,
  onChange,
}: {
  segment: string;
  selected: string[];
  groups: PainfulGroup[];
  readOnly: boolean;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    maxH: number;
  } | null>(null);

  // Under the button when there is room, else above it; kept inside the window on every side.
  const place = useCallback(() => {
    const r = box.current?.querySelector('[data-movements-btn]')?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(288, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    setPos(
      below >= 220 || below >= above
        ? { top: r.bottom + 4, left, maxH: Math.max(140, Math.min(380, below)) }
        : {
            bottom: window.innerHeight - r.top + 4,
            left,
            maxH: Math.max(140, Math.min(380, above)),
          }
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onScroll = (e: Event) => {
      const action = popoverScrollAction(
        e.target,
        box.current?.querySelector('[data-movements-btn]'),
        menu.current
      );
      if (action === 'ignore') return;
      if (action === 'close') setOpen(false);
      else place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const toggle = (m: string) =>
    onChange(selected.includes(m) ? selected.filter((x) => x !== m) : [...selected, m]);
  const addTyped = () => {
    const v = typed.trim();
    if (!v) return;
    if (!selected.includes(v)) onChange([...selected, v]);
    setTyped('');
  };
  // The chosen movements come first, ticked, so any of them (typed ones too) can be unticked here.
  const chosenGroup: PainfulGroup = { label: 'Chosen', items: selected };
  const rows: PainfulGroup[] = [chosenGroup, ...groups].filter((g) => g.items.length > 0);

  return (
    <span ref={box} className="flex min-w-0 items-center">
      {readOnly ? (
        <span className="text-label">{selected.length ? selected.join(', ') : '—'}</span>
      ) : (
        <Button
          data-movements-btn=""
          type="button"
          aria-expanded={open}
          aria-label={`${segment} movements`}
          title={selected.join(', ') || undefined}
          onClick={() => setOpen((v) => !v)}
          className={`-mx-2 inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-md border border-transparent px-2 text-label hover:border-[var(--border)] focus-visible:border-[var(--teal)] ${
            selected.length ? 'text-[var(--ink)]' : 'font-semibold text-[var(--teal)]'
          }`}
        >
          <span className="truncate">
            {selected.length ? selected.slice(0, 2).join(', ') : 'Add movements'}
          </span>
          {selected.length > 2 && (
            <span className="shrink-0 rounded-full bg-[var(--paper)] px-1.5 text-xs text-[var(--muted)]">
              +{selected.length - 2}
            </span>
          )}
          <span aria-hidden="true" className="shrink-0 text-hint text-[var(--muted)]">
            {open ? '▲' : '▼'}
          </span>
        </Button>
      )}
      {open &&
        !readOnly &&
        pos &&
        createPortal(
          <div
            ref={menu}
            role="group"
            aria-label={`${segment} painful movements`}
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              maxHeight: pos.maxH,
            }}
            className="z-50 w-72 max-w-[calc(100vw-16px)] space-y-2 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs shadow-lg"
          >
            {rows.length === 0 && (
              <p className="text-[var(--muted)]">Nothing suggested — type one below.</p>
            )}
            {rows.map((g) => (
              <div key={g.label}>
                <div className="mb-1 text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {g.label}
                </div>
                <ul className="m-0 grid list-none grid-cols-2 gap-x-2 gap-y-0.5 p-0">
                  {g.items.map((m) => (
                    <li key={m}>
                      <label className="flex min-h-7 cursor-pointer items-center gap-1.5 rounded px-1 hover:bg-[var(--paper)]">
                        <input
                          type="checkbox"
                          checked={selected.includes(m)}
                          onChange={() => toggle(m)}
                          className="h-3.5 w-3.5 accent-[var(--teal-mid)]"
                        />
                        <span>{m}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="flex items-center gap-1.5 border-t border-[var(--border)] pt-2">
              <input
                type="text"
                aria-label={`${segment} other painful movement`}
                placeholder="+ other"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTyped();
                  }
                }}
                className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              />
              <Button
                type="button"
                disabled={!typed.trim()}
                onClick={addTyped}
                className="min-h-7 rounded-md bg-[var(--teal)] px-2.5 font-semibold text-white disabled:opacity-40"
              >
                Add
              </Button>
              <Button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-7 rounded-md px-2 font-semibold text-[var(--muted)] hover:underline"
              >
                Done
              </Button>
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
