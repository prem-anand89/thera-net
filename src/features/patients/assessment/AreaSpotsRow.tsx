/**
 * "Where in the knee?" under the complaint area picker: optional places inside each chosen area. Deliberately no pills,
 * so it reads as a different question from the area pills above it: a joined bar for the side, a tick list for the spot.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import { AREA_SPOT_OPTIONS, cleanSpot, spotWords } from '@/domain/assessment/areaSpots';
import { COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import type { AreaSpot, ComplaintAreaKey, ComplaintSiteV14 } from '@/domain/assessment/payload';

export function AreaSpotsRow({
  label,
  areas,
  areaSpots,
  disabled,
  onChange,
}: {
  /** Accessible name: "Where exactly", "Secondary complaint 1 where exactly". */
  label: string;
  areas: readonly ComplaintAreaKey[];
  areaSpots: ComplaintSiteV14['areaSpots'];
  disabled?: boolean;
  onChange: (area: ComplaintAreaKey, spot: AreaSpot | undefined) => void;
}) {
  if (!areas.length) return null;
  if (disabled) {
    const lines = areas.map((a) => [a, spotWords(a, areaSpots?.[a])] as const).filter(([, words]) => words);
    if (!lines.length) return null;
    return (
      <p className="mt-2 text-xs text-[var(--ink)]" data-testid="area-spots-read">
        {lines.map(([a, words]) => `${COMPLAINT_AREAS[a].label}: ${words}`).join(' · ')}
      </p>
    );
  }
  return (
    <div className="mt-3 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3" data-testid="area-spots">
      {areas.map((a) => (
        <OneArea key={a} label={label} area={a} spot={cleanSpot(areaSpots?.[a]) ?? {}} onChange={(s) => onChange(a, s)} />
      ))}
    </div>
  );
}

const toggled = <T,>(list: readonly T[] | undefined, x: T): T[] => (list?.includes(x) ? list.filter((y) => y !== x) : [...(list ?? []), x]);

function OneArea({ label, area, spot, onChange }: { label: string; area: ComplaintAreaKey; spot: AreaSpot; onChange: (spot: AreaSpot) => void }) {
  const [open, setOpen] = useState(false);
  const { faces, spots } = AREA_SPOT_OPTIONS[area];
  const name = COMPLAINT_AREAS[area].label;
  // A word saved from an earlier list still shows, so it can be read and removed.
  const allSpots = [...spots, ...(spot.spots ?? []).filter((s) => !spots.includes(s))];
  const chosen = [...(spot.spots ?? []), spot.other?.trim() ?? ''].filter(Boolean).join(', ');
  const longLabels = faces.some((f) => f.label.length > 10);
  return (
    <div role="group" aria-label={`${label}, ${name}`} className="space-y-2 py-3">
      <p className="text-xs font-semibold text-[var(--ink)]">
        Where in {COMPLAINT_AREAS[area].to}? <span className="font-normal text-[var(--muted)]">Optional</span>
      </p>
      {faces.length > 0 && (
        <div
          className={`grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] ${
            longLabels ? 'grid-cols-2' : faces.length === 4 ? 'grid-cols-4' : faces.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {faces.map((f, i) => {
            const on = Boolean(spot.faces?.includes(f.key));
            return (
              <Button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...spot, faces: toggled(spot.faces, f.key) })}
                className={`min-h-10 px-1.5 text-label font-medium transition-colors ${
                  longLabels && faces.length % 2 === 1 && i === faces.length - 1 ? 'col-span-2' : ''
                } ${on ? 'bg-[var(--teal-mid)] text-white' : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--teal-light)]'}`}
              >
                {f.label}
              </Button>
            );
          })}
        </div>
      )}
      <Button
        type="button"
        aria-expanded={open}
        aria-label={`Exact spot in ${COMPLAINT_AREAS[area].to}${chosen ? `: ${chosen}` : ''}`}
        onClick={() => setOpen(!open)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-left text-label"
      >
        <span className={chosen ? 'min-w-0 font-medium text-[var(--ink)]' : 'text-[var(--muted)]'}>{chosen || 'Exact spot'}</span>
        <span aria-hidden="true" className="text-hint text-[var(--muted)]">
          {open ? '▴' : '▾'}
        </span>
      </Button>
      {open && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5">
          <div className="grid grid-cols-2 gap-x-3">
            {allSpots.map((s) => (
              <label key={s} className="flex min-h-10 cursor-pointer items-center gap-2 text-label text-[var(--ink)]">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-[var(--teal-mid)]"
                  checked={Boolean(spot.spots?.includes(s))}
                  onChange={() => onChange({ ...spot, spots: toggled(spot.spots, s) })}
                />
                {s}
              </label>
            ))}
          </div>
          <input
            aria-label={`${label}, ${name}, other`}
            className="mb-1.5 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
            placeholder="Or type it, e.g. two fingers below the kneecap"
            maxLength={80}
            value={spot.other ?? ''}
            onChange={(e) => onChange({ ...spot, other: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
