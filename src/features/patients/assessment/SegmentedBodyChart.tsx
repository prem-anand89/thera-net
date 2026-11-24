import { useId, useMemo, useState } from 'react';
import bodyChartUrl from '@/assets/body-chart.png';
import { Button } from '@/components/Button';
import {
  BC_CLIP_PATHS,
  BC_SEGMENTS,
  MIDLINE_SEGMENTS,
  polygonPathD,
  SEGMENT_NAMES,
  SEGMENT_TO_REGION,
  segmentKeysForRegion,
} from '@/domain/assessment/bodyChartSegments';
import type { AssessmentPayloadV14, RegionKey, Side } from '@/domain/assessment/payload';

type SymptomTone = 'pain' | 'stiffness' | 'weakness' | 'numbness' | 'swelling';

// Semi-transparent multiply fills matching the owner-approved redesign mockup.
const SYM_FILL: Readonly<Record<SymptomTone, string>> = {
  pain: 'rgba(244, 63, 94, 0.36)',
  stiffness: 'rgba(245, 158, 11, 0.34)',
  weakness: 'rgba(20, 184, 166, 0.34)',
  numbness: 'rgba(99, 102, 241, 0.34)',
  swelling: 'rgba(100, 116, 139, 0.30)',
};

const LEGEND_ITEMS: readonly { key: SymptomTone; label: string }[] = [
  { key: 'pain', label: 'Pain' },
  { key: 'stiffness', label: 'Stiffness' },
  { key: 'weakness', label: 'Weakness' },
  { key: 'numbness', label: 'Numbness' },
  { key: 'swelling', label: 'Swelling' },
];

function toneForSymptoms(symptoms?: readonly string[]): SymptomTone {
  const list = symptoms ?? [];
  if (list.includes('Pain')) return 'pain';
  if (list.includes('Numbness/tingling')) return 'numbness';
  if (list.includes('Stiffness')) return 'stiffness';
  if (list.includes('Weakness')) return 'weakness';
  if (list.includes('Swelling')) return 'swelling';
  return 'pain';
}

interface SegmentHighlight {
  key: string;
  fill?: string;
  history: boolean;
  details: string[];
}

function segmentTitle(segKey: string): string {
  const [code, side] = segKey.split('|');
  const base = SEGMENT_NAMES[code] ?? code;
  if (side === 'Left' || side === 'Right') return `${side} ${base}`;
  return base;
}

/**
 * Dynamic segmented Front + Back body chart (Stecco regions clipped to
 * `body-chart.png` silhouettes, `mix-blend-mode: multiply`).
 *
 * Auto-shades from Chief Complaint, Secondary Complaints, and Past History
 * (diagonal hatch). Clicking any segment inspects its details and offers a
 * one-tap action to set it as the primary complaint region/side.
 */
export function SegmentedBodyChart({
  payload,
  readOnly,
  onSelectRegion,
}: {
  payload: AssessmentPayloadV14;
  readOnly: boolean;
  onSelectRegion?: (region: RegionKey, side?: Side) => void;
}) {
  const uid = useId().replace(/:/g, '');
  const [inspectedKey, setInspectedKey] = useState<string | null>(null);

  const highlights = useMemo(() => {
    const map = new Map<string, SegmentHighlight>();
    const ensure = (key: string): SegmentHighlight => {
      let cur = map.get(key);
      if (!cur) {
        cur = { key, history: false, details: [] };
        map.set(key, cur);
      }
      return cur;
    };

    // 1. Secondary complaints (drawn first so primary complaint tint takes priority)
    for (const sc of payload.chiefComplaint.secondaryComplaints ?? []) {
      if (!sc.region) continue;
      const fill = SYM_FILL[toneForSymptoms(sc.symptoms)];
      const symText = sc.symptoms?.length ? sc.symptoms.join(', ') : 'Secondary complaint';
      for (const k of segmentKeysForRegion(sc.region, sc.side)) {
        const h = ensure(k);
        if (!h.fill) h.fill = fill;
        h.details.push(`Secondary: ${symText}`);
      }
    }

    // 2. Primary complaint
    const cc = payload.chiefComplaint;
    if (cc.anatomicalRegion) {
      const fill = SYM_FILL[toneForSymptoms(cc.primaryComplaint)];
      const nrs = cc.painProfile?.nrs.current;
      const bits = [
        cc.primaryComplaint?.length ? cc.primaryComplaint.join(', ') : 'Primary complaint',
        nrs !== undefined ? `NRS ${nrs}/10` : '',
        cc.since ?? '',
      ].filter(Boolean);
      for (const k of segmentKeysForRegion(cc.anatomicalRegion, cc.side)) {
        const h = ensure(k);
        h.fill = fill;
        h.details.unshift(`Primary: ${bits.join(' · ')}`);
      }
    }

    // 3. Past History (surgeries & traumas) -> diagonal hatch overlay
    for (const s of payload.history.surgeries ?? []) {
      if (!s.region || s.region === 'Other') continue;
      const label = [s.detail || 'Past surgery', s.date ? `(${s.date.slice(0, 4)})` : '']
        .filter(Boolean)
        .join(' ');
      for (const k of segmentKeysForRegion(s.region, s.side)) {
        const h = ensure(k);
        h.history = true;
        h.details.push(`History: ${label}`);
      }
    }
    for (const t of payload.history.traumas ?? []) {
      if (!t.region || t.region === 'Other') continue;
      const label = [t.detail || 'Past injury', t.date ? `(${t.date.slice(0, 4)})` : '']
        .filter(Boolean)
        .join(' ');
      for (const k of segmentKeysForRegion(t.region, t.side)) {
        const h = ensure(k);
        h.history = true;
        h.details.push(`History: ${label}`);
      }
    }

    return map;
  }, [payload.chiefComplaint, payload.history]);

  // Default inspected segment: first primary segment, if any
  const primaryKeys = useMemo(
    () =>
      payload.chiefComplaint.anatomicalRegion
        ? segmentKeysForRegion(payload.chiefComplaint.anatomicalRegion, payload.chiefComplaint.side)
        : [],
    [payload.chiefComplaint.anatomicalRegion, payload.chiefComplaint.side],
  );
  const activeKey = inspectedKey ?? primaryKeys[0] ?? null;
  const activeHighlight = activeKey ? highlights.get(activeKey) : undefined;
  const activeCode = activeKey ? activeKey.split('|')[0] : null;
  const activeSide = activeKey ? activeKey.split('|')[1] : null;
  const activeRegion = activeCode ? SEGMENT_TO_REGION[activeCode] : undefined;

  const canApplyRegion =
    !readOnly &&
    Boolean(onSelectRegion) &&
    Boolean(activeRegion) &&
    (activeRegion !== payload.chiefComplaint.anatomicalRegion ||
      (activeSide &&
        activeSide !== 'N/A' &&
        !MIDLINE_SEGMENTS.has(activeCode ?? '') &&
        activeSide !== payload.chiefComplaint.side));

  const clipId = `bc-clip-${uid}`;
  const hatchId = `bc-hatch-${uid}`;

  return (
    <div className="space-y-2.5">
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="grid grid-cols-2 border-b border-[var(--border)] bg-[var(--paper)] px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
          <span>Front</span>
          <span>Back</span>
        </div>
        <svg
          viewBox="45 36 595 472"
          role="img"
          aria-label="Segmented anatomical body chart (front and back)"
          className="block h-auto w-full select-none"
        >
          <defs>
            <clipPath id={clipId}>
              <path d={BC_CLIP_PATHS.front} />
              <path d={BC_CLIP_PATHS.back} />
            </clipPath>
            <pattern
              id={hatchId}
              width="7"
              height="7"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke="var(--slate)"
                strokeWidth="2.2"
                strokeOpacity="0.5"
              />
            </pattern>
          </defs>

          <image href={bodyChartUrl} x="0" y="0" width="1000" height="512" />

          <g clipPath={`url(#${clipId})`} style={{ mixBlendMode: 'multiply' }}>
            {Object.entries(BC_SEGMENTS).map(([segKey, polys]) => {
              const hl = highlights.get(segKey);
              const isSelected = activeKey === segKey;
              const label = segmentTitle(segKey);
              return (['front', 'back'] as const).map((view) => {
                const pts = polys[view];
                if (!pts || pts.length < 3) return null;
                const d = polygonPathD(pts);
                return (
                  <g key={`${segKey}-${view}`}>
                    <path
                      d={d}
                      fill={hl?.fill ?? 'transparent'}
                      stroke={isSelected ? 'var(--teal)' : 'none'}
                      strokeWidth={isSelected ? 2 : 0}
                      className="cursor-pointer transition-opacity hover:fill-[var(--teal)]/20"
                      onClick={() => setInspectedKey(segKey)}
                    >
                      <title>{label}</title>
                    </path>
                    {hl?.history && (
                      <path
                        d={d}
                        fill={`url(#${hatchId})`}
                        className="pointer-events-none"
                      />
                    )}
                  </g>
                );
              });
            })}
          </g>
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted)]">
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: SYM_FILL[item.key] }}
            />
            {item.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <span
            className="inline-block h-2.5 w-2.5 rounded-xs border border-dashed border-[var(--slate)]"
            style={{
              background:
                'repeating-linear-gradient(-45deg, var(--slate) 0 1px, transparent 1px 4px)',
            }}
          />
          History
        </span>
      </div>

      {/* Selected segment detail */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-xs">
        {activeKey ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--ink)]">{segmentTitle(activeKey)}</span>
              <span className="font-num text-[10px] text-[var(--muted)] tabular-nums">
                {activeKey}
              </span>
            </div>
            {activeHighlight?.details.length ? (
              <ul className="space-y-0.5 text-[var(--muted)]">
                {activeHighlight.details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="text-[var(--muted)]">No symptoms recorded on this segment.</p>
            )}
            {canApplyRegion && activeRegion && (
              <Button
                type="button"
                onClick={() =>
                  onSelectRegion?.(
                    activeRegion,
                    activeSide === 'Left' || activeSide === 'Right' ? activeSide : undefined,
                  )
                }
                className="mt-1 inline-flex items-center rounded-md border border-[var(--teal)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
              >
                Set as primary region
              </Button>
            )}
          </div>
        ) : (
          <p className="text-[var(--muted)]">
            Tap any body region on the map or pick an anatomical region in Chief complaint.
          </p>
        )}
      </div>
    </div>
  );
}
