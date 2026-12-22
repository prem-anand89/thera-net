import { useId, useMemo } from 'react';
import bodyChartUrl from '@/assets/body-chart.png';
import { BC_CLIP_PATHS, BC_SEGMENTS, polygonPathD } from '@/domain/assessment/bodyChartSegments';
import { chartLayers, fillDrawsOn, type SegmentLayer } from '@/domain/assessment/chartLayers';
import type { AssessmentPayloadV14, ChartSymptom } from '@/domain/assessment/payload';
import { toLocalDateStr } from '@/domain/schedule';
import { CHART_HISTORY, chartFill } from '../assessmentColours';

/** Print-only: hatching is drawn thicker and never fainter than this, so it matches its legend on paper. */
const PRINT_HATCH_SCALE = 1.4;
const PRINT_HATCH_MIN_OPACITY = 0.8;

/** Spine segments draw only on the back silhouette so thoracic/lumbar complaints never shade the abdomen. */
const BACK_ONLY_SEGMENTS: ReadonlySet<string> = new Set(['TH|N/A', 'LU|N/A']);
const VIEWS: readonly ('front' | 'back')[] = ['front', 'back'];

function drawsOn(segKey: string, view: 'front' | 'back'): boolean {
  return !(view === 'front' && BACK_ONLY_SEGMENTS.has(segKey));
}

const SYMPTOM_LEGEND: readonly { key: ChartSymptom; label: string }[] = [
  { key: 'Pain', label: 'Pain' },
  { key: 'Stiffness', label: 'Stiffness' },
  { key: 'Weakness', label: 'Weakness' },
  { key: 'Numbness/tingling', label: 'Numbness' },
  { key: 'Swelling', label: 'Swelling' },
];

function visibleMarks(layers: Map<string, SegmentLayer>): {
  symptoms: ChartSymptom[];
  hasSurgery: boolean;
  hasInjury: boolean;
} {
  const symptomsPresent = new Set<ChartSymptom>();
  let hasSurgery = false;
  let hasInjury = false;

  for (const [segKey, layer] of layers.entries()) {
    const polys = BC_SEGMENTS[segKey];
    if (!polys) continue;
    const hasDrawableView = VIEWS.some((view) => {
      const pts = polys[view];
      return Boolean(pts && pts.length >= 3 && (drawsOn(segKey, view) || fillDrawsOn(segKey, view, layer)));
    });
    if (!hasDrawableView) continue;

    if (layer.fill) symptomsPresent.add(layer.fill.symptom);
    if (layer.history?.pattern === 'surgery') hasSurgery = true;
    if (layer.history?.pattern === 'injury') hasInjury = true;
  }

  return {
    symptoms: SYMPTOM_LEGEND.map((item) => item.key).filter((k) => symptomsPresent.has(k)),
    hasSurgery,
    hasInjury,
  };
}

/** True when the chart has at least one symptom fill or past-history pattern to print. */
export function hasPrintableBodyMarks(
  payload: AssessmentPayloadV14,
  referenceDate?: string
): boolean {
  const layers = chartLayers(payload, referenceDate ?? toLocalDateStr(new Date()));
  const marks = visibleMarks(layers);
  return marks.symptoms.length > 0 || marks.hasSurgery || marks.hasInjury;
}

/**
 * Read-only print-size body map for the printed Assessment summary block.
 * Draws only symptom fills and past-surgery/injury patterns from `chartLayers` — no tap handlers,
 * no selection state, no finding count badges. Returns `null` when nothing is drawn on the chart.
 */
export function PrintBodyMap({
  payload,
  referenceDate,
}: {
  payload: AssessmentPayloadV14;
  referenceDate?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const today = referenceDate ?? toLocalDateStr(new Date());
  const layers = useMemo(() => chartLayers(payload, today), [payload, today]);
  const marks = useMemo(() => visibleMarks(layers), [layers]);

  if (marks.symptoms.length === 0 && !marks.hasSurgery && !marks.hasInjury) {
    return null;
  }

  const frameClipId = `pbm-frame-${uid}`;
  const clipId = `pbm-clip-${uid}`;
  const surgId = `pbm-surg-${uid}`;
  const injId = `pbm-inj-${uid}`;
  const tile = CHART_HISTORY.tile;

  return (
    <figure
      className="ap-bodymap flex flex-col items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 pb-1.5 pt-2"
      data-testid="print-body-map"
    >
      <div className="grid w-full grid-cols-2 text-center text-[8.5px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
        <span>Front</span>
        <span>Back</span>
      </div>

      <svg
        viewBox="45 36 595 472"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Body map showing marked symptoms and history"
        className="mt-0.5 block w-full"
      >
        <defs>
          <clipPath id={frameClipId}>
            <rect x="45" y="36" width="595" height="472" />
          </clipPath>
          <clipPath id={clipId}>
            <path d={BC_CLIP_PATHS.front} />
            <path d={BC_CLIP_PATHS.back} />
          </clipPath>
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
              strokeWidth={CHART_HISTORY.surgeryLine * PRINT_HATCH_SCALE}
            />
          </pattern>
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
              strokeWidth={CHART_HISTORY.injuryLine * PRINT_HATCH_SCALE}
            />
            <line
              x1="0"
              y1="0"
              x2={tile}
              y2="0"
              stroke={CHART_HISTORY.line}
              strokeWidth={CHART_HISTORY.injuryLine * PRINT_HATCH_SCALE}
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

        {/* Symptom fills (multiply-blended so anatomical line art stays sharp) */}
        <g clipPath={`url(#${clipId})`} style={{ mixBlendMode: 'multiply' }}>
          {Object.entries(BC_SEGMENTS).map(([segKey, polys]) => {
            const layer = layers.get(segKey);
            const fill = layer?.fill;
            if (!fill) return null;
            return VIEWS.map((view) => {
              const pts = polys[view];
              if (!pts || pts.length < 3 || !fillDrawsOn(segKey, view, layer)) return null;
              return (
                <path
                  key={`${segKey}-${view}`}
                  d={polygonPathD(pts)}
                  data-print-segment={segKey}
                  data-print-symptom={fill.symptom}
                  fill={chartFill(fill.symptom, fill.strength)}
                />
              );
            });
          })}
        </g>

        {/* Past surgery / injury patterns */}
        <g clipPath={`url(#${clipId})`} style={{ mixBlendMode: 'multiply' }}>
          {Object.entries(BC_SEGMENTS).map(([segKey, polys]) => {
            const history = layers.get(segKey)?.history;
            if (!history) return null;
            const patUrl = history.pattern === 'surgery' ? `url(#${surgId})` : `url(#${injId})`;
            // Paper and the 200 px map wash out the faint 'older' hatch; print never goes below 0.8.
            const opacity = Math.max(
              CHART_HISTORY.opacity[history.strength],
              PRINT_HATCH_MIN_OPACITY
            );
            return VIEWS.map((view) => {
              const pts = polys[view];
              if (!pts || pts.length < 3 || !drawsOn(segKey, view)) return null;
              return (
                <path
                  key={`hist-${segKey}-${view}`}
                  d={polygonPathD(pts)}
                  data-print-history={history.pattern}
                  fill={patUrl}
                  opacity={opacity}
                />
              );
            });
          })}
        </g>
      </svg>

      <figcaption className="mt-1.5 flex flex-wrap justify-center gap-x-2.5 gap-y-1 text-[8.5px] leading-tight text-[var(--muted)]">
        {marks.symptoms.map((symptom) => {
          const item = SYMPTOM_LEGEND.find((l) => l.key === symptom);
          return (
            <span key={symptom} className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-[2px] border border-[var(--ink)]/20"
                style={{ backgroundColor: chartFill(symptom, 'primary') }}
              />
              {item?.label ?? symptom}
            </span>
          );
        })}
        {marks.hasSurgery && (
          <span className="inline-flex items-center gap-1">
            <svg
              width="8"
              height="8"
              viewBox="0 0 8 8"
              aria-hidden="true"
              className="shrink-0 rounded-[2px]"
            >
              <rect
                width="8"
                height="8"
                fill={CHART_HISTORY.ground}
                stroke="var(--ink)"
                strokeOpacity="0.25"
                strokeWidth="0.7"
              />
              <line x1="0" y1="8" x2="8" y2="0" stroke={CHART_HISTORY.line} strokeWidth="1.2" />
            </svg>
            Past surgery
          </span>
        )}
        {marks.hasInjury && (
          <span className="inline-flex items-center gap-1">
            <svg
              width="8"
              height="8"
              viewBox="0 0 8 8"
              aria-hidden="true"
              className="shrink-0 rounded-[2px]"
            >
              <rect
                width="8"
                height="8"
                fill={CHART_HISTORY.ground}
                stroke="var(--ink)"
                strokeOpacity="0.25"
                strokeWidth="0.7"
              />
              <line x1="0" y1="8" x2="8" y2="0" stroke={CHART_HISTORY.line} strokeWidth="1" />
              <line x1="0" y1="0" x2="8" y2="8" stroke={CHART_HISTORY.line} strokeWidth="1" />
            </svg>
            Past injury
          </span>
        )}
      </figcaption>
    </figure>
  );
}
