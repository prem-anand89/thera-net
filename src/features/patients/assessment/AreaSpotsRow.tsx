/** "Where exactly?" under the complaint area picker: optional one-tap places inside each chosen area. */
import { useState } from 'react';
import { AREA_SPOT_OPTIONS, cleanSpot, spotWords } from '@/domain/assessment/areaSpots';
import { COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import type { AreaSpot, ComplaintAreaKey, ComplaintSiteV14 } from '@/domain/assessment/payload';
import { ChipButton } from './AssessmentControls';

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
    <div className="mt-2.5 space-y-2 border-l-2 border-[var(--teal)]/40 pl-3" data-testid="area-spots">
      {areas.map((a) => (
        <OneArea key={a} label={label} area={a} named={areas.length > 1} spot={cleanSpot(areaSpots?.[a]) ?? {}} onChange={(s) => onChange(a, s)} />
      ))}
    </div>
  );
}

const toggled = <T,>(list: readonly T[] | undefined, x: T): T[] => (list?.includes(x) ? list.filter((y) => y !== x) : [...(list ?? []), x]);

function OneArea({
  label,
  area,
  named,
  spot,
  onChange,
}: {
  label: string;
  area: ComplaintAreaKey;
  named: boolean;
  spot: AreaSpot;
  onChange: (spot: AreaSpot) => void;
}) {
  const [typing, setTyping] = useState(false);
  const { faces, spots } = AREA_SPOT_OPTIONS[area];
  const name = COMPLAINT_AREAS[area].label;
  // A word saved from an earlier list still shows, so it can be read and removed.
  const allSpots = [...spots, ...(spot.spots ?? []).filter((s) => !spots.includes(s))];
  const showOther = typing || Boolean(spot.other);
  return (
    <div role="group" aria-label={`${label}, ${name}`} className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-medium text-[var(--ink)]">
        {named ? `${name}: where exactly?` : 'Where exactly?'} <span className="font-normal text-[var(--muted)]">Optional</span>
      </span>
      {faces.map((f) => (
        <ChipButton key={f.key} selected={Boolean(spot.faces?.includes(f.key))} onClick={() => onChange({ ...spot, faces: toggled(spot.faces, f.key) })}>
          {f.label}
        </ChipButton>
      ))}
      {allSpots.map((s) => (
        <ChipButton key={s} selected={Boolean(spot.spots?.includes(s))} onClick={() => onChange({ ...spot, spots: toggled(spot.spots, s) })}>
          {s}
        </ChipButton>
      ))}
      <ChipButton
        dashed
        selected={showOther}
        onClick={() => {
          if (showOther) onChange({ ...spot, other: undefined });
          setTyping(!showOther);
        }}
      >
        Other
      </ChipButton>
      {showOther && (
        <input
          aria-label={`${label}, ${name}, other`}
          className="min-h-9 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm sm:w-64"
          placeholder="e.g. two fingers below the kneecap"
          maxLength={80}
          autoFocus={typing && !spot.other}
          value={spot.other ?? ''}
          onChange={(e) => {
            setTyping(true);
            onChange({ ...spot, other: e.target.value });
          }}
        />
      )}
    </div>
  );
}
