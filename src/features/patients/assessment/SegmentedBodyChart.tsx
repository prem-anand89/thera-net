import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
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

/**
 * Expanded invisible tap targets (in SVG viewBox coordinates) for small
 * anatomical regions — head/jaw, neck, wrists, hands, and feet — rendered
 * outside the silhouette clip path so tapping them is effortless on touch
 * screens without distorting the drawn shading.
 */
interface HitBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const SMALL_SEGMENT_HIT_BOXES: Readonly<Record<string, readonly HitBox[]>> = {
  'CP|N/A': [
    { x: 158, y: 36, width: 63, height: 60 },
    { x: 470, y: 36, width: 62, height: 59 },
  ],
  'CL|N/A': [
    { x: 165, y: 92, width: 49, height: 35 },
    { x: 476, y: 92, width: 49, height: 35 },
  ],
  'CA|Right': [
    { x: 86, y: 242, width: 38, height: 32 },
    { x: 566, y: 242, width: 38, height: 32 },
  ],
  'CA|Left': [
    { x: 254, y: 242, width: 38, height: 32 },
    { x: 396, y: 242, width: 38, height: 32 },
  ],
  'DI|Right': [
    { x: 66, y: 268, width: 54, height: 54 },
    { x: 570, y: 268, width: 54, height: 54 },
  ],
  'DI|Left': [
    { x: 260, y: 268, width: 54, height: 54 },
    { x: 376, y: 268, width: 54, height: 54 },
  ],
  'PE|Right': [
    { x: 136, y: 472, width: 48, height: 38 },
    { x: 504, y: 472, width: 48, height: 38 },
  ],
  'PE|Left': [
    { x: 196, y: 472, width: 48, height: 38 },
    { x: 450, y: 472, width: 48, height: 38 },
  ],
};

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

function BodyChartCanvas({
  uid,
  highlights,
  activeKey,
  onSelectSegment,
  enlarged,
  onOpenEnlarge,
  enlargeBtnWrapRef,
}: {
  uid: string;
  highlights: Map<string, SegmentHighlight>;
  activeKey: string | null;
  onSelectSegment: (segKey: string) => void;
  enlarged: boolean;
  onOpenEnlarge?: () => void;
  enlargeBtnWrapRef?: RefObject<HTMLSpanElement>;
}) {
  const clipId = `bc-clip-${uid}`;
  const hatchId = `bc-hatch-${uid}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--paper)] px-2.5 py-1">
        <div className="grid flex-1 grid-cols-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
          <span>Front</span>
          <span>Back</span>
        </div>
        {!enlarged && onOpenEnlarge && (
          <span ref={enlargeBtnWrapRef} className="shrink-0">
            <Button
              type="button"
              onClick={onOpenEnlarge}
              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
            >
              ⤢ Enlarge
            </Button>
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-1">
        <svg
          viewBox="45 36 595 472"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Segmented anatomical body chart (front and back)"
          className="block h-full max-h-full w-full min-h-[240px] select-none"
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

          {/* Derived shading clipped cleanly to body silhouette */}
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
                      data-segment={segKey}
                      fill={hl?.fill ?? 'transparent'}
                      stroke={isSelected ? 'var(--teal)' : 'none'}
                      strokeWidth={isSelected ? 2 : 0}
                      className="cursor-pointer transition-opacity hover:fill-[var(--teal)]/20"
                      onClick={() => onSelectSegment(segKey)}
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

          {/* Larger invisible hit areas for small segments (head/jaw, neck, wrists, hands, feet) */}
          <g data-testid="small-segment-hit-targets">
            {Object.entries(SMALL_SEGMENT_HIT_BOXES).map(([segKey, boxes]) => {
              const label = segmentTitle(segKey);
              return boxes.map((box, idx) => (
                <rect
                  key={`${segKey}-hit-${idx}`}
                  x={box.x}
                  y={box.y}
                  width={box.width}
                  height={box.height}
                  rx={6}
                  fill="transparent"
                  data-hit-segment={segKey}
                  aria-label={label}
                  className="cursor-pointer"
                  onClick={() => onSelectSegment(segKey)}
                >
                  <title>{label}</title>
                </rect>
              ));
            })}
          </g>
        </svg>
      </div>
    </div>
  );
}

/**
 * Dynamic segmented Front + Back body chart (Stecco regions clipped to
 * `body-chart.png` silhouettes, `mix-blend-mode: multiply`).
 *
 * Auto-shades from Chief Complaint, Secondary Complaints, and Past History
 * (diagonal hatch) — derived only, never stored in `payload`. Clicking any
 * segment inspects its name and details and offers a one-tap action to set it
 * as the primary complaint region/side.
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
  const [enlarged, setEnlarged] = useState(false);
  const enlargeBtnWrapRef = useRef<HTMLSpanElement>(null);
  const closeBtnWrapRef = useRef<HTMLSpanElement>(null);
  const wasEnlargedRef = useRef(false);

  // Close enlarged overlay on Escape; manage focus open -> Close, close -> Enlarge button.
  useEffect(() => {
    if (enlarged) {
      wasEnlargedRef.current = true;
      closeBtnWrapRef.current?.querySelector('button')?.focus();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setEnlarged(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    if (wasEnlargedRef.current) {
      wasEnlargedRef.current = false;
      enlargeBtnWrapRef.current?.querySelector('button')?.focus();
    }
  }, [enlarged]);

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

  const legend = (
    <div
      data-testid="body-chart-legend"
      className="flex shrink-0 flex-nowrap items-center justify-between gap-1 overflow-x-auto whitespace-nowrap text-[10px] text-[var(--muted)] min-[1440px]:text-[11px]"
    >
      {LEGEND_ITEMS.map((item) => (
        <span key={item.key} className="inline-flex shrink-0 items-center gap-1">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-xs min-[1440px]:h-2.5 min-[1440px]:w-2.5"
            style={{ backgroundColor: SYM_FILL[item.key] }}
          />
          {item.label}
        </span>
      ))}
      <span className="inline-flex shrink-0 items-center gap-1">
        <span
          className="inline-block h-2 w-2 shrink-0 rounded-xs border border-dashed border-[var(--slate)] min-[1440px]:h-2.5 min-[1440px]:w-2.5"
          style={{
            background:
              'repeating-linear-gradient(-45deg, var(--slate) 0 1px, transparent 1px 4px)',
          }}
        />
        History
      </span>
    </div>
  );

  const detailCard = (
    <div
      data-testid="body-chart-detail"
      className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-xs"
    >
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
  );

  return (
    <>
      <div className="flex h-full min-h-0 flex-col gap-2">
        <BodyChartCanvas
          uid={uid}
          highlights={highlights}
          activeKey={activeKey}
          onSelectSegment={setInspectedKey}
          enlarged={false}
          onOpenEnlarge={() => setEnlarged(true)}
          enlargeBtnWrapRef={enlargeBtnWrapRef}
        />
        {legend}
        {detailCard}
      </div>

      {/* Enlarged overlay: full screen on phone & iPad, ~80% viewport on desktop */}
      {enlarged && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged body chart"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 desktop:p-6"
        >
          <div className="absolute inset-0" onClick={() => setEnlarged(false)} />
          <div className="relative z-10 flex h-full w-full flex-col gap-2.5 bg-[var(--surface)] p-3.5 shadow-2xl desktop:h-[82vh] desktop:w-[82vw] desktop:max-w-[1160px] desktop:rounded-2xl desktop:border desktop:border-[var(--border)] desktop:p-4">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[var(--ink)]">Body chart</h2>
              <span ref={closeBtnWrapRef}>
                <Button
                  type="button"
                  onClick={() => setEnlarged(false)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                >
                  Close
                </Button>
              </span>
            </div>
            <BodyChartCanvas
              uid={`${uid}-lg`}
              highlights={highlights}
              activeKey={activeKey}
              onSelectSegment={setInspectedKey}
              enlarged
            />
            {legend}
            {detailCard}
          </div>
        </div>
      )}
    </>
  );
}
