import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import bodyChartUrl from '@/assets/body-chart.png';
import { Button } from '@/components/Button';
import {
  BC_CLIP_PATHS,
  BC_SEGMENTS,
  MIDLINE_SEGMENTS,
  polygonPathD,
  SEGMENT_NAMES,
  SEGMENT_TO_REGION,
} from '@/domain/assessment/bodyChartSegments';
import { chartKeysFor, chartLayers, fillDrawsOn, type SegmentLayer } from '@/domain/assessment/chartLayers';
import {
  CHART_SYMPTOMS,
  type AssessmentPayloadV14,
  type BodyChartMarkV14,
  type ChartSymptom,
  type RegionKey,
  type Side,
} from '@/domain/assessment/payload';
import { clinicToday } from '@/features/hep/useHepData';
import {
  CHART_FINDING_BADGE,
  CHART_HISTORY,
  chartFill,
} from './assessmentColours';
import { assessmentInputCls } from './AssessmentControls';

const PHONE_MAX_WIDTH = 743;

const LEGEND_ITEMS: readonly { key: ChartSymptom; label: string }[] = [
  { key: 'Pain', label: 'Pain' },
  { key: 'Stiffness', label: 'Stiffness' },
  { key: 'Weakness', label: 'Weakness' },
  { key: 'Numbness/tingling', label: 'Numbness' },
  { key: 'Swelling', label: 'Swelling' },
];

interface HitBox {
  readonly view: 'front' | 'back';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Expanded invisible tap targets for small regions (head/jaw, neck, wrists, hands, feet). */
const SMALL_SEGMENT_HIT_BOXES: Readonly<Record<string, readonly HitBox[]>> = {
  'CP|N/A': [
    { view: 'front', x: 158, y: 36, width: 63, height: 60 },
    { view: 'back', x: 470, y: 36, width: 62, height: 59 },
  ],
  'CL|N/A': [
    { view: 'front', x: 165, y: 95, width: 49, height: 28 },
    { view: 'back', x: 476, y: 95, width: 49, height: 28 },
  ],
  'CA|Right': [
    { view: 'front', x: 86, y: 242, width: 38, height: 32 },
    { view: 'back', x: 566, y: 242, width: 38, height: 32 },
  ],
  'CA|Left': [
    { view: 'front', x: 254, y: 242, width: 38, height: 32 },
    { view: 'back', x: 396, y: 242, width: 38, height: 32 },
  ],
  'DI|Right': [
    { view: 'front', x: 66, y: 268, width: 54, height: 54 },
    { view: 'back', x: 570, y: 268, width: 54, height: 54 },
  ],
  'DI|Left': [
    { view: 'front', x: 260, y: 268, width: 54, height: 54 },
    { view: 'back', x: 376, y: 268, width: 54, height: 54 },
  ],
  'PE|Right': [
    { view: 'front', x: 136, y: 472, width: 48, height: 38 },
    { view: 'back', x: 504, y: 472, width: 48, height: 38 },
  ],
  'PE|Left': [
    { view: 'front', x: 196, y: 472, width: 48, height: 38 },
    { view: 'back', x: 450, y: 472, width: 48, height: 38 },
  ],
};

/**
 * Verified centre points inside `BC_CLIP_PATHS.front` for every Stecco segment
 * (computed from polygon ∩ front silhouette). Limb polygons extend outside the
 * silhouette into whitespace, so naive polygon centroids would miss the body.
 */
const FRONT_DOT_ANCHOR: Readonly<Record<string, readonly [number, number]>> = {
  'CP|N/A': [189, 70],
  'CL|N/A': [189.5, 112],
  'SC|Right': [161, 119],
  'SC|Left': [218, 119],
  'TH|N/A': [189, 159],
  'LU|N/A': [189, 217],
  'PV|N/A': [190, 262],
  'CX|Right': [162, 290],
  'CX|Left': [217, 290],
  'GE|Right': [166, 365],
  'GE|Left': [213, 365],
  'TA|Right': [166, 440],
  'TA|Left': [212, 441],
  'PE|Right': [162, 491],
  'PE|Left': [216, 491],
  'HU|Right': [135, 160],
  'HU|Left': [244, 160],
  'CU|Right': [120, 220],
  'CU|Left': [258, 220],
  'CA|Right': [108, 257],
  'CA|Left': [271, 257],
  'DI|Right': [97, 286],
  'DI|Left': [282, 287],
};

/** Spine segments read only on the back view: their front shape is the chest / abdomen, so a lumbar complaint or
 *  surgery must not shade the belly. The front shape stays tappable. */
const BACK_ONLY_SEGMENTS: ReadonlySet<string> = new Set(['TH|N/A', 'LU|N/A']);
const drawsOn = (segKey: string, view: 'front' | 'back') => !(view === 'front' && BACK_ONLY_SEGMENTS.has(segKey));
/** The back figure sits this far right of the front one in the chart image. */
const BACK_OFFSET_X = 312;
/** Where a segment's finding badge goes: spine and scapula on the back figure, everything else on the front. */
const BACK_BADGE_ANCHOR: Readonly<Record<string, readonly [number, number]>> = {
  'SC|Right': [528, 144],
  'SC|Left': [473, 144],
};
function dotAnchor(segKey: string): { view: 'front' | 'back'; at: readonly [number, number] } | null {
  const backAt = BACK_BADGE_ANCHOR[segKey];
  if (backAt) return { view: 'back', at: backAt };
  const a = FRONT_DOT_ANCHOR[segKey];
  if (!a) return null;
  return BACK_ONLY_SEGMENTS.has(segKey) ? { view: 'back', at: [a[0] + BACK_OFFSET_X, a[1]] } : { view: 'front', at: a };
}

function segmentTitle(segKey: string): string {
  const [code, side] = segKey.split('|');
  const base = SEGMENT_NAMES[code] ?? code;
  if (side === 'Left' || side === 'Right') return `${side} ${base}`;
  return base;
}

/** Whether a segment's findings include a high-significance cue (positive test, painful movement, or marked weakness). */
function hasSignificantFinding(findings: readonly string[]): boolean {
  return findings.some(
    (f) => /⚡|positive/i.test(f) || /\b[0-3][+-]?\/5\b/.test(f),
  );
}

function useAutoPhone(explicit?: boolean): boolean {
  const [detected, setDetected] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.innerWidth > 0 && window.innerWidth <= PHONE_MAX_WIDTH
      : false,
  );
  useEffect(() => {
    if (explicit !== undefined) return;
    const update = () =>
      setDetected(window.innerWidth > 0 && window.innerWidth <= PHONE_MAX_WIDTH);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [explicit]);
  return explicit ?? detected;
}

interface LayerFlags {
  complaints: boolean;
  history: boolean;
  findings: boolean;
}

function BodyChartCanvas({
  uid,
  layers,
  layerFlags,
  activeKey,
  onSelectSegment,
  enlarged,
  viewMode,
  isPhone,
  viewCounts,
  onChangeViewMode,
  onOpenEnlarge,
  enlargeBtnWrapRef,
}: {
  uid: string;
  layers: Map<string, SegmentLayer>;
  layerFlags: LayerFlags;
  activeKey: string | null;
  onSelectSegment: (segKey: string) => void;
  enlarged: boolean;
  viewMode: 'both' | 'front' | 'back';
  isPhone?: boolean;
  viewCounts?: { front: number; back: number };
  onChangeViewMode?: (v: 'both' | 'front' | 'back') => void;
  onOpenEnlarge?: () => void;
  enlargeBtnWrapRef?: RefObject<HTMLSpanElement>;
}) {
  const clipId = `bc-clip-${uid}`;
  const frameClipId = `bc-frame-${uid}`;
  const surgId = `bc-surg-${uid}`;
  const injId = `bc-inj-${uid}`;
  const singleView = viewMode === 'both' ? undefined : viewMode;
  const views: readonly ('front' | 'back')[] = singleView ? [singleView] : ['front', 'back'];
  const [hovered, setHovered] = useState<{ segKey: string; view: 'front' | 'back' } | null>(null);

  // Clip the source PNG strictly to the active figure(s) so the 3rd side-view silhouette
  // (x > 640 in body-chart.png) can never peek into wide-aspect containers.
  const frameRect =
    singleView === 'front'
      ? { x: 45, y: 36, w: 300, h: 472 }
      : singleView === 'back'
        ? { x: 345, y: 36, w: 295, h: 472 }
        : { x: 45, y: 36, w: 595, h: 472 };
  const viewBox = `${frameRect.x} ${frameRect.y} ${frameRect.w} ${frameRect.h}`;
  const tile = CHART_HISTORY.tile;

  // Non-enlarged views hug the figures' own proportions (no empty band above the heads or below the feet). "Both" is
  // 595:472; a single Front or Back figure is 300:472, so it fills the rail's width and is about twice as tall as
  // either figure in "Both" (owner, 2026-11-26), capped at 520 px or 60% of the screen height on short screens.
  const outerCls = enlarged
    ? 'flex min-h-[240px] flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]'
    : 'flex shrink-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]';
  const canvasWrapCls = enlarged
    ? 'relative min-h-0 flex-1 overflow-hidden'
    : singleView
      ? 'relative aspect-[300/472] max-h-[min(520px,60vh)] w-full overflow-hidden'
      : 'relative aspect-[595/472] w-full overflow-hidden';

  const viewOptions: readonly ('both' | 'front' | 'back')[] = isPhone
    ? ['front', 'back']
    : ['both', 'front', 'back'];

  return (
    <div className={outerCls}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--paper)] px-2.5 py-1">
        {!enlarged && onChangeViewMode ? (
          <div
            role="group"
            aria-label="Body chart view"
            className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
          >
            {viewOptions.map((v, idx) => {
              const active = viewMode === v;
              const sideCount =
                v === 'front' ? (viewCounts?.front ?? 0) : v === 'back' ? (viewCounts?.back ?? 0) : 0;
              const baseLabel = v === 'both' ? 'Both' : v === 'front' ? 'Front' : 'Back';
              const label =
                // The hidden side's marks, so a single view never hides findings unnoticed (phone and desktop).
                v !== 'both' && !active && viewMode !== 'both' && sideCount > 0 ? `${baseLabel} · ${sideCount}` : baseLabel;
              return (
                <Button
                  key={v}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeViewMode(v)}
                  className={`px-2 py-0.5 text-[11px] font-medium transition-colors ${idx > 0 ? 'border-l border-[var(--border)]' : ''
                    } ${active
                      ? 'bg-[var(--teal-mid)] text-white'
                      : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                    }`}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        ) : (
          <div className="grid flex-1 grid-cols-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            <span>Front</span>
            <span>Back</span>
          </div>
        )}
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

      {/* Absolute-positioned SVG inside relative wrapper guarantees head-to-toe fit with zero overflow in Chrome & Firefox */}
      <div className={canvasWrapCls}>
        <svg
          viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={
            singleView
              ? `Segmented anatomical body chart (${singleView})`
              : 'Segmented anatomical body chart (front and back)'
          }
          data-chart-view={viewMode}
          className="absolute inset-1 h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)] select-none"
        >
          <defs>
            <clipPath id={frameClipId}>
              <rect x={frameRect.x} y={frameRect.y} width={frameRect.w} height={frameRect.h} />
            </clipPath>
            <clipPath id={clipId}>
              {views.includes('front') && <path d={BC_CLIP_PATHS.front} />}
              {views.includes('back') && <path d={BC_CLIP_PATHS.back} />}
            </clipPath>
            {/* Surgery pattern: muted grey ground + single diagonal lines */}
            <pattern
              id={surgId}
              width={tile}
              height={tile}
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width={tile} height={tile} fill={CHART_HISTORY.ground} />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={tile}
                stroke={CHART_HISTORY.line}
                strokeWidth={CHART_HISTORY.surgeryLine}
              />
            </pattern>
            {/* Injury pattern: muted grey ground + crossed diagonal lines */}
            <pattern
              id={injId}
              width={tile}
              height={tile}
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width={tile} height={tile} fill={CHART_HISTORY.ground} />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={tile}
                stroke={CHART_HISTORY.line}
                strokeWidth={CHART_HISTORY.injuryLine}
              />
              <line
                x1="0"
                y1="0"
                x2={tile}
                y2="0"
                stroke={CHART_HISTORY.line}
                strokeWidth={CHART_HISTORY.injuryLine}
              />
            </pattern>
          </defs>

          <image
            href={bodyChartUrl}
            x="0"
            y="0"
            width="1000"
            height="512"
            clipPath={`url(#${frameClipId})`}
          />

          {/* Layer 1: Symptom fills (multiply blended, clipped to body silhouette) + primary outline */}
          <g clipPath={`url(#${clipId})`} style={{ mixBlendMode: 'multiply' }}>
            {Object.entries(BC_SEGMENTS).map(([segKey, polys]) => {
              const layer = layers.get(segKey);
              const fill = layerFlags.complaints ? layer?.fill : undefined;
              const isPrimary = layerFlags.complaints && Boolean(layer?.primary);
              const radiation = layerFlags.complaints ? layer?.radiation : undefined;
              const history = layerFlags.history ? layer?.history : undefined;
              const findingsCount = layerFlags.findings ? (layer?.findings.length ?? 0) : 0;
              const isSelected = activeKey === segKey;
              const label = segmentTitle(segKey);
              return views.map((view) => {
                const pts = polys[view];
                if (!pts || pts.length < 3) return null;
                const d = polygonPathD(pts);
                const shows = fillDrawsOn(segKey, view, layer);
                const isHovered = hovered?.segKey === segKey && hovered?.view === view;
                return (
                  <path
                    key={`${segKey}-${view}`}
                    d={d}
                    data-segment={segKey}
                    data-view={view}
                    data-hovered={isHovered ? 'true' : undefined}
                    data-fill-symptom={shows ? fill?.symptom : undefined}
                    data-fill-strength={shows ? fill?.strength : undefined}
                    data-primary={shows && isPrimary ? 'true' : undefined}
                    data-radiation={shows && radiation ? radiation : undefined}
                    data-history={shows && history ? `${history.pattern}:${history.strength}` : undefined}
                    data-findings={
                      view === dotAnchor(segKey)?.view && findingsCount > 0 ? String(findingsCount) : undefined
                    }
                    fill={shows && fill ? chartFill(fill.symptom, fill.strength) : 'transparent'}
                    stroke={
                      shows && isSelected
                        ? 'var(--teal-mid)'
                        : shows && radiation === 'destination'
                          ? chartFill('Pain', 'primary')
                          : 'none'
                    }
                    strokeWidth={shows && (isSelected || radiation === 'destination') ? 1.5 : 0}
                    strokeDasharray={shows && (isSelected || radiation === 'destination') ? '4 2' : undefined}
                    className={`cursor-pointer transition-opacity hover:fill-[var(--teal)]/20 ${isHovered ? 'fill-[var(--teal)]/20' : ''
                      }`}
                    onMouseEnter={() => setHovered({ segKey, view })}
                    onMouseLeave={() =>
                      setHovered((cur) =>
                        cur?.segKey === segKey && cur?.view === view ? null : cur,
                      )
                    }
                    onClick={() => onSelectSegment(segKey)}
                  >
                    <title>{label}</title>
                  </path>
                );
              });
            })}
          </g>

          {/* Layer 2: Past surgery / injury patterns (drawn ABOVE fill, multiply blended, opacity by recency) */}
          {layerFlags.history && (
            <g
              clipPath={`url(#${clipId})`}
              data-testid="chart-history-layer"
              style={{ mixBlendMode: 'multiply' }}
            >
              {Object.entries(BC_SEGMENTS).map(([segKey, polys]) => {
                const history = layers.get(segKey)?.history;
                if (!history) return null;
                const patUrl = history.pattern === 'surgery' ? `url(#${surgId})` : `url(#${injId})`;
                const opacity = CHART_HISTORY.opacity[history.strength];
                return views.map((view) => {
                  const pts = polys[view];
                  if (!pts || pts.length < 3 || !drawsOn(segKey, view)) return null;
                  return (
                    <path
                      key={`hist-${segKey}-${view}`}
                      d={polygonPathD(pts)}
                      data-history-overlay={segKey}
                      data-history-pattern={history.pattern}
                      data-history-strength={history.strength}
                      fill={patUrl}
                      opacity={opacity}
                      className="pointer-events-none"
                    />
                  );
                });
              })}
            </g>
          )}

          {/* Layer 3: Key-finding compact count pill (one badge per segment, anchored inside the silhouette) */}
          {layerFlags.findings && (
            <g data-testid="chart-findings-layer">
              {Array.from(layers.entries()).map(([segKey, layer]) => {
                const count = layer.findings.length;
                if (count === 0) return null;
                const anchor = dotAnchor(segKey);
                if (!anchor || !views.includes(anchor.view)) return null;
                const [cx, cy] = anchor.at;
                const significant = hasSignificantFinding(layer.findings);
                const style = significant
                  ? CHART_FINDING_BADGE.significant
                  : CHART_FINDING_BADGE.routine;
                const tooltip = layer.findings
                  .map((t) => t.replace(/\s*⚡/g, ' (painful)'))
                  .join('; ');
                return (
                  <g
                    key={`badge-${segKey}`}
                    data-finding-badge={segKey}
                    data-finding-priority={significant ? 'significant' : 'routine'}
                    className="pointer-events-none"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={CHART_FINDING_BADGE.radius}
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth={CHART_FINDING_BADGE.strokeWidth}
                    />
                    <text
                      x={cx}
                      y={cy + 0.5}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="8.5"
                      fontWeight="700"
                      fill={style.text}
                    >
                      {count}
                    </text>
                    <title>{tooltip}</title>
                  </g>
                );
              })}
            </g>
          )}

          {/* Larger invisible hit areas for small segments (head/jaw, neck, wrists, hands, feet) */}
          <g data-testid="small-segment-hit-targets">
            {Object.entries(SMALL_SEGMENT_HIT_BOXES).map(([segKey, boxes]) => {
              const label = segmentTitle(segKey);
              return boxes
                .filter((b) => views.includes(b.view))
                .map((box, idx) => (
                  <rect
                    key={`${segKey}-hit-${box.view}-${idx}`}
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    rx={6}
                    fill="transparent"
                    data-hit-segment={segKey}
                    data-hit-view={box.view}
                    aria-label={label}
                    className="cursor-pointer"
                    onMouseEnter={() => setHovered({ segKey, view: box.view })}
                    onMouseLeave={() =>
                      setHovered((cur) =>
                        cur?.segKey === segKey && cur?.view === box.view ? null : cur,
                      )
                    }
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
 * Dynamic segmented Front + Back body chart drawn strictly from `chartLayers`.
 *
 * All shading, history patterns, and key-finding dots are derived on render and
 * never written to `payload`. The only chart-owned stored data is
 * `payload.bodyChart.segments` ("Mark symptom here").
 */
export function SegmentedBodyChart({
  payload,
  readOnly,
  today,
  isPhone: isPhoneProp,
  onSelectRegion,
  onAddSecondary,
  onAddHistory,
  onSetMark,
  onRemoveMark,
}: {
  payload: AssessmentPayloadV14;
  readOnly: boolean;
  /** Clinic's YYYY-MM-DD today used by `chartLayers` for recency fading. */
  today?: string;
  /** Phone (< 744 px) shows Front / Back toggle; omit to auto-detect from viewport width. */
  isPhone?: boolean;
  onSelectRegion?: (region: RegionKey, side?: Side) => void;
  onAddSecondary?: (region: RegionKey, side?: Side) => void;
  onAddHistory?: (kind: 'surgery' | 'injury', region: RegionKey, side?: Side) => void;
  onSetMark?: (mark: BodyChartMarkV14) => void;
  onRemoveMark?: (segment: string) => void;
}) {
  const uid = useId().replace(/:/g, '');
  const isPhone = useAutoPhone(isPhoneProp);
  const effectiveToday = today ?? clinicToday({});

  const [inspectedKey, setInspectedKey] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const [phoneView, setPhoneView] = useState<'front' | 'back'>('front');
  const [desktopView, setDesktopView] = useState<'both' | 'front' | 'back'>('both');
  const [layerFlags, setLayerFlags] = useState<LayerFlags>({
    complaints: true,
    history: true,
    findings: true,
  });

  // Inline action sub-menus inside the fixed-height detail card
  const [historyChooserOpen, setHistoryChooserOpen] = useState(false);
  const [markMenuOpen, setMarkMenuOpen] = useState(false);
  const [markSymptom, setMarkSymptom] = useState<ChartSymptom>('Pain');
  const [markNote, setMarkNote] = useState('');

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

  const layers = useMemo(
    () => chartLayers(payload, effectiveToday),
    [payload, effectiveToday],
  );

  // Active segments count per view (for phone Front / Back tab labels)
  const phoneCounts = useMemo(() => {
    let front = 0;
    let back = 0;
    for (const [segKey, layer] of layers.entries()) {
      const hasComplaint = layerFlags.complaints && Boolean(layer.fill || layer.primary);
      const hasHist = layerFlags.history && Boolean(layer.history);
      const findView = layerFlags.findings && layer.findings.length > 0 ? dotAnchor(segKey)?.view : undefined;
      const complaintFront = hasComplaint && fillDrawsOn(segKey, 'front', layer);
      const complaintBack = hasComplaint && fillDrawsOn(segKey, 'back', layer);
      if (complaintFront || (drawsOn(segKey, 'front') && hasHist) || findView === 'front') front++;
      if (complaintBack || hasHist || findView === 'back') back++;
    }
    return { front, back };
  }, [layers, layerFlags]);

  // Default inspected segment: first primary segment, if any
  const primaryKeys = useMemo(
    () =>
      payload.chiefComplaint.anatomicalRegion
        ? chartKeysFor(payload.chiefComplaint.anatomicalRegion, payload.chiefComplaint.side)
        : [],
    [payload.chiefComplaint.anatomicalRegion, payload.chiefComplaint.side],
  );
  const activeKey = inspectedKey ?? primaryKeys[0] ?? null;
  const activeLayer = activeKey ? layers.get(activeKey) : undefined;
  const activeCode = activeKey ? activeKey.split('|')[0] : null;
  const activeSideRaw = activeKey ? activeKey.split('|')[1] : null;
  const activeRegion = activeCode ? SEGMENT_TO_REGION[activeCode] : undefined;
  const activeSide: Side | undefined =
    activeSideRaw === 'Left' || activeSideRaw === 'Right' ? activeSideRaw : undefined;
  const normalizedMarkSegment = activeKey
    ? activeCode && MIDLINE_SEGMENTS.has(activeCode)
      ? `${activeCode}|N/A`
      : activeKey
    : null;

  const existingMark = useMemo(
    () =>
      normalizedMarkSegment
        ? (payload.bodyChart?.segments ?? []).find((m) => m.segment === normalizedMarkSegment)
        : undefined,
    [payload.bodyChart?.segments, normalizedMarkSegment],
  );

  const handleSelectSegment = (segKey: string) => {
    setInspectedKey(segKey);
    setHistoryChooserOpen(false);
    setMarkMenuOpen(false);
  };

  const complaintItems = (activeLayer?.items ?? []).filter((i) => i.layer === 'complaint');
  const historyItems = (activeLayer?.items ?? []).filter((i) => i.layer === 'history');
  const findingItems = (activeLayer?.items ?? []).filter((i) => i.layer === 'finding');

  const layerSwitches = (
    <div
      data-testid="body-chart-layer-switches"
      className="flex shrink-0 flex-wrap items-center gap-1"
      role="group"
      aria-label="Body chart layers"
    >
      {(
        [
          ['complaints', 'Complaints & past pain'],
          ['history', 'Surgery & injury'],
          ['findings', 'Key findings'],
        ] as const
      ).map(([key, label]) => {
        const on = layerFlags[key];
        return (
          <Button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => setLayerFlags((prev) => ({ ...prev, [key]: !prev[key] }))}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${on
              ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
              : 'border-[var(--border)] bg-[var(--paper)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
              }`}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );

  const legend = (
    <div data-testid="body-chart-legend" className="shrink-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] leading-tight text-[var(--muted)]">
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} className="inline-flex shrink-0 items-center gap-1">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-xs"
              style={{ backgroundColor: chartFill(item.key, 'primary') }}
            />
            {item.label}
          </span>
        ))}
        <span className="inline-flex shrink-0 items-center gap-1">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-xs border border-[var(--slate)]/50"
            style={{
              background:
                'repeating-linear-gradient(-45deg, var(--slate) 0 1.2px, var(--slate-light) 1.2px 4px)',
            }}
          />
          Surgery
        </span>
        <span className="inline-flex shrink-0 items-center gap-1">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-xs border border-[var(--slate)]/50"
            style={{
              background:
                'repeating-linear-gradient(-45deg, var(--slate) 0 1px, transparent 1px 4px), repeating-linear-gradient(45deg, var(--slate) 0 1px, var(--slate-light) 1px 4px)',
            }}
          />
          Injury
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-caption leading-tight text-[var(--muted)]/85">
        <span>Today strongest → older fainter</span>
        {layerFlags.findings && (
          <span className="inline-flex items-center gap-1">
            <span className="font-num inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--ink)] text-[8px] font-bold text-white">
              n
            </span>
            Findings
          </span>
        )}
      </div>
    </div>
  );

  const actionBtnCls =
    'inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal-strong)] disabled:cursor-not-allowed disabled:opacity-50';

  const renderDetailCard = (compact: boolean) => (
    <div
      data-testid="body-chart-detail"
      className={
        compact
          ? 'max-h-[150px] min-h-[110px] shrink-0 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-xs'
          : 'min-h-[140px] flex-1 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-xs'
      }
    >
      {activeKey ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--ink)]">{segmentTitle(activeKey)}</span>
          </div>

          {complaintItems.length + historyItems.length + findingItems.length > 0 ? (
            <div className="space-y-1 text-[11px] leading-snug">
              {complaintItems.length > 0 && (
                <div>
                  <span className="font-semibold text-[var(--muted)]">Complaint: </span>
                  <span className="text-[var(--ink)]">
                    {complaintItems.map((i) => i.text).join('; ')}
                  </span>
                </div>
              )}
              {historyItems.length > 0 && (
                <div>
                  <span className="font-semibold text-[var(--muted)]">History: </span>
                  <span className="text-[var(--ink)]">
                    {historyItems.map((i) => i.text).join('; ')}
                  </span>
                </div>
              )}
              {findingItems.length > 0 && (
                <div>
                  <span className="font-semibold text-[var(--muted)]">Finding: </span>
                  {findingItems.length === 1 ? (
                    <span className="font-num text-[var(--ink)] tabular-nums">
                      {findingItems[0].text.replace(/\s*⚡/g, ' (painful)')}
                    </span>
                  ) : (
                    <ul className="font-num mt-0.5 list-disc space-y-0.5 pl-4 text-[var(--ink)] tabular-nums">
                      {findingItems.map((i, idx) => (
                        <li key={idx}>{i.text.replace(/\s*⚡/g, ' (painful)')}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--muted)]">No findings recorded on this segment.</p>
          )}

          {/* Four segment actions (disabled when readOnly) */}
          {activeRegion && (
            <div className="space-y-1.5 border-t border-[var(--border)]/70 pt-1.5">
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  disabled={readOnly}
                  onClick={() => onSelectRegion?.(activeRegion, activeSide)}
                  className={actionBtnCls}
                >
                  Set as primary
                </Button>
                <Button
                  type="button"
                  disabled={readOnly}
                  onClick={() => onAddSecondary?.(activeRegion, activeSide)}
                  className={actionBtnCls}
                >
                  + Secondary complaint
                </Button>
                <Button
                  type="button"
                  disabled={readOnly}
                  aria-expanded={historyChooserOpen}
                  onClick={() => {
                    setHistoryChooserOpen((v) => !v);
                    setMarkMenuOpen(false);
                  }}
                  className={actionBtnCls}
                >
                  + Past surgery / injury
                </Button>
                <Button
                  type="button"
                  disabled={readOnly}
                  aria-expanded={markMenuOpen}
                  onClick={() => {
                    if (!markMenuOpen) {
                      setMarkSymptom(existingMark?.symptom ?? 'Pain');
                      setMarkNote(existingMark?.note ?? '');
                    }
                    setMarkMenuOpen((v) => !v);
                    setHistoryChooserOpen(false);
                  }}
                  className={actionBtnCls}
                >
                  Mark symptom here
                </Button>
                {existingMark && normalizedMarkSegment && (
                  <Button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      onRemoveMark?.(normalizedMarkSegment);
                      setMarkMenuOpen(false);
                    }}
                    className="inline-flex items-center rounded-md border border-[var(--rust)]/40 bg-[var(--rust-light)] px-2 py-0.5 text-[11px] font-medium text-[var(--rust-text)] transition-colors hover:border-[var(--rust)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Remove mark
                  </Button>
                )}
              </div>

              {/* Small Surgery / Injury chooser */}
              {historyChooserOpen && !readOnly && (
                <div
                  data-testid="chart-history-chooser"
                  className="flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                >
                  <span className="text-[11px] text-[var(--muted)]">Add to History:</span>
                  <Button
                    type="button"
                    onClick={() => {
                      onAddHistory?.('surgery', activeRegion, activeSide);
                      setHistoryChooserOpen(false);
                    }}
                    className={actionBtnCls}
                  >
                    Surgery
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      onAddHistory?.('injury', activeRegion, activeSide);
                      setHistoryChooserOpen(false);
                    }}
                    className={actionBtnCls}
                  >
                    Injury
                  </Button>
                </div>
              )}

              {/* Small "Mark symptom here" menu */}
              {markMenuOpen && !readOnly && normalizedMarkSegment && (
                <div
                  data-testid="chart-mark-menu"
                  className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5"
                >
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Mark symptom">
                    {CHART_SYMPTOMS.map((sym) => {
                      const active = markSymptom === sym;
                      return (
                        <Button
                          key={sym}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setMarkSymptom(sym)}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${active
                            ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                            : 'border-[var(--border)] bg-[var(--paper)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                            }`}
                        >
                          {sym}
                        </Button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Mark symptom note"
                      value={markNote}
                      onChange={(e) => setMarkNote(e.target.value)}
                      placeholder="Optional note…"
                      className={`${assessmentInputCls} !py-0.5 !text-[11px]`}
                    />
                    <Button
                      type="button"
                      onClick={() => {
                        const trimmed = markNote.trim();
                        onSetMark?.({
                          segment: normalizedMarkSegment,
                          symptom: markSymptom,
                          ...(trimmed ? { note: trimmed } : {}),
                        });
                        setMarkMenuOpen(false);
                      }}
                      className="shrink-0 rounded-md bg-[var(--teal)] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[var(--teal-strong)]"
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-[var(--muted)]">
          Tap any body region on the map or pick an anatomical region in Chief complaint.
        </p>
      )}
    </div>
  );

  return (
    <>
      <div className="flex h-full min-h-0 flex-col gap-1.5">
        <BodyChartCanvas
          uid={uid}
          layers={layers}
          layerFlags={layerFlags}
          activeKey={activeKey}
          onSelectSegment={handleSelectSegment}
          enlarged={false}
          viewMode={isPhone ? phoneView : desktopView}
          isPhone={isPhone}
          viewCounts={phoneCounts}
          onChangeViewMode={(v) => {
            if (isPhone) {
              if (v === 'front' || v === 'back') setPhoneView(v);
            } else {
              setDesktopView(v);
            }
          }}
          onOpenEnlarge={() => setEnlarged(true)}
          enlargeBtnWrapRef={enlargeBtnWrapRef}
        />
        {layerSwitches}
        {legend}
        {renderDetailCard(false)}
      </div>

      {/* Enlarged overlay: portalled to document.body so it sits above the sticky assessment header */}
      {enlarged &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Enlarged body chart"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 desktop:p-6"
          >
            <div className="absolute inset-0" onClick={() => setEnlarged(false)} />
            <div className="relative z-10 flex h-full w-full flex-col gap-2 bg-[var(--surface)] p-3.5 shadow-2xl desktop:h-[82vh] desktop:w-[82vw] desktop:max-w-[1160px] desktop:rounded-2xl desktop:border desktop:border-[var(--border)] desktop:p-4">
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
                layers={layers}
                layerFlags={layerFlags}
                activeKey={activeKey}
                onSelectSegment={handleSelectSegment}
                enlarged
                viewMode="both"
              />
              {layerSwitches}
              {legend}
              {renderDetailCard(true)}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
