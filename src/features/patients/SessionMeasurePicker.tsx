import { useState } from 'react';
import { Button } from '@/components/Button';
import { chipSelect, chipSelectChevron, pillAccent } from '@/components/ui';
import type { RegionKey } from '@/domain/assessment/payload';
import { REGION_OPTIONS } from '@/domain/assessment/regions';
import {
  MEASURE_SIDES, measureName, measureUnit, needsSide, type MeasureKind, type MeasureSide,
} from '@/domain/sessionMeasureNames';
import {
  FUNC_SCREEN_BY_REGION, MMT_BY_REGION, ROM_BY_REGION, SPECIAL_TESTS_BY_REGION,
} from './assessment/objectiveCatalogs';

const LIST_BY_KIND: Partial<Record<MeasureKind, Readonly<Record<string, readonly string[]>>>> = {
  rom: ROM_BY_REGION,
  strength: MMT_BY_REGION,
  functional: FUNC_SCREEN_BY_REGION,
  special: SPECIAL_TESTS_BY_REGION,
};
/** Kinds that are not listed by body region. */
const FIXED_LISTS: Partial<Record<MeasureKind, readonly string[]>> = {
  balance: ['Single-leg stance', 'Tandem stance', 'Romberg'],
  tone: ['Elbow flexors', 'Wrist flexors', 'Hip adductors', 'Knee flexors', 'Knee extensors', 'Plantarflexors'],
};
const OTHER_PLACEHOLDER: Record<MeasureKind, string> = {
  rom: 'Other movement, e.g. Big toe extension',
  strength: 'Other muscle, e.g. Tibialis anterior',
  functional: 'Other test, e.g. Sit to stand',
  balance: 'Other balance test',
  tone: 'Other muscle group',
  special: 'Other special test',
};

const chip = (active: boolean) =>
  `min-h-8 rounded-full border px-3 text-xs font-medium disabled:opacity-50 pointer-coarse:min-h-11 ${
    active
      ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
  }`;

/**
 * Says what a hand-added measure is before it is added: body region, side, then the movement, muscle or test. Stays open
 * so several can be added in a row; each one is its own row in the note.
 */
export function SessionMeasurePicker({
  kind, title, defaultRegion, defaultSide, addedNames, onAdd, onClose,
}: {
  kind: MeasureKind;
  title: string;
  defaultRegion: RegionKey | '';
  defaultSide: MeasureSide | null;
  addedNames: ReadonlySet<string>;
  onAdd: (name: string, unit: string) => void;
  onClose: () => void;
}) {
  const [region, setRegion] = useState<RegionKey | ''>(defaultRegion);
  const [side, setSide] = useState<MeasureSide | null>(defaultSide);
  const [other, setOther] = useState('');

  const byRegion = LIST_BY_KIND[kind];
  const items = byRegion ? (region ? (byRegion[region] ?? []) : []) : (FIXED_LISTS[kind] ?? []);
  const sideRequired = byRegion && !region ? kind !== 'functional' : needsSide(kind, region);
  const midline = Boolean(byRegion && region) && !needsSide(kind, region) && kind !== 'functional';
  const nameOf = (item: string, listed: boolean) =>
    measureName({ kind, region, item, side: midline ? null : side, listed });
  const blocked = (item: string) => !side && needsSide(kind, region, item);
  const waitingForSide = !side && items.some((i) => needsSide(kind, region, i));

  function addOther() {
    const name = nameOf(other, false);
    if (!name || (sideRequired && !side)) return;
    onAdd(name, measureUnit(kind, region, other));
    setOther('');
  }

  return (
    <div role="group" aria-label={`Add ${title}`} className="mt-2 space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {byRegion && (
          <label className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
            Region
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionKey | '')}
              style={chipSelectChevron}
              className={`${chipSelect} pointer-coarse:min-h-11`}
            >
              <option value="">Choose…</option>
              {REGION_OPTIONS.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </select>
          </label>
        )}
        {!midline && (
          <div role="group" aria-label="Side" className="flex items-center gap-1.5">
            {MEASURE_SIDES.map((s) => (
              <Button
                key={s.value}
                type="button"
                aria-pressed={side === s.value}
                onClick={() => setSide(side === s.value ? null : s.value)}
                className={chip(side === s.value)}
              >
                {s.label}
              </Button>
            ))}
          </div>
        )}
        <Button type="button" onClick={onClose} className="ml-auto min-h-8 px-2 text-xs font-medium text-[var(--teal-strong)] pointer-coarse:min-h-11">
          Close
        </Button>
      </div>
      {byRegion && !region && <p className="text-xs text-[var(--muted)]">Choose a region to see its list.</p>}
      {waitingForSide && <p className="text-xs text-[var(--muted)]">Choose a side first.</p>}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {items.map((item) => {
            const added = !blocked(item) && addedNames.has(nameOf(item, true).toLowerCase());
            return (
              <Button
                key={item}
                type="button"
                disabled={added || blocked(item)}
                onClick={() => onAdd(nameOf(item, true), measureUnit(kind, region, item))}
                className={chip(false)}
              >
                {added ? '✓' : '+'} {item}
              </Button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          aria-label={OTHER_PLACEHOLDER[kind].split(',')[0]}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addOther();
            }
          }}
          placeholder={OTHER_PLACEHOLDER[kind]}
          className="min-h-8 min-w-[12rem] max-w-[24rem] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] pointer-coarse:min-h-11"
        />
        <Button type="button" className={`${pillAccent} pointer-coarse:min-h-11`} disabled={!other.trim() || (sideRequired && !side)} onClick={addOther}>
          Add
        </Button>
      </div>
      {sideRequired && !side && other.trim() && !waitingForSide && (
        <p className="text-xs text-[var(--muted)]">Choose a side to add it.</p>
      )}
    </div>
  );
}
