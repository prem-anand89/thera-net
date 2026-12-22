/**
 * Picks an individual area (Ankle, Foot, Heel, Scapula…) for an exam row or an extra exam region, in place of the
 * combined exam regions (owner, 2026-12-03). The exam set it opens is the area's region (stored on rows as before);
 * the area decides which items come first. The abdomen has no exam set and is not offered.
 */
import { useState } from 'react';
import { COMPLAINT_AREA_GROUPS, COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import {
  COMPLAINT_AREA_KEYS,
  type ComplaintAreaKey,
  type RegionKey,
} from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { assessmentSelectCls } from './AssessmentControls';

export function ExamAreaSelect({
  ariaLabel,
  region,
  placeholder = 'Area…',
  disabled,
  className,
  onPick,
}: {
  ariaLabel: string;
  /** The exam region already chosen (shown until an area is picked). */
  region?: RegionKey | '';
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** `undefined` clears. */
  onPick: (pick: { area: ComplaintAreaKey; region: RegionKey } | undefined) => void;
}) {
  // The area picked in this session; the stored row only keeps its region.
  const [picked, setPicked] = useState<ComplaintAreaKey | null>(null);
  const known = picked && COMPLAINT_AREAS[picked].region === region ? picked : null;
  const value = known ?? (region ? '__region' : '');
  return (
    <select
      aria-label={ariaLabel}
      disabled={disabled}
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        if (v === '__region') return;
        if (!v) {
          setPicked(null);
          onPick(undefined);
          return;
        }
        const area = v as ComplaintAreaKey;
        const r = COMPLAINT_AREAS[area].region;
        if (!r) return;
        setPicked(area);
        onPick({ area, region: r });
      }}
      className={className ?? `${assessmentSelectCls} w-full !px-1.5 !py-0.5 !text-hint`}
    >
      <option value="">{placeholder}</option>
      {region && !known && (
        <option value="__region" disabled>
          {regionLabel(region)} (pick an area)
        </option>
      )}
      {COMPLAINT_AREA_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {COMPLAINT_AREA_KEYS.filter(
            (k) => COMPLAINT_AREAS[k].group === g.key && COMPLAINT_AREAS[k].region
          ).map((k) => (
            <option key={k} value={k}>
              {COMPLAINT_AREAS[k].label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
