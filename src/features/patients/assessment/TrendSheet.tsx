import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { formatDateDM } from '@/domain/fiscalYear';
import type { TrendPoint, TrendSeries } from '@/domain/sports/trend';
import { trendHasLine } from '@/domain/sports/trend';
import type { Side } from '@/domain/sports/types';

const W = 320;
const H = 190;
const PAD = { l: 40, r: 12, t: 12, b: 28 };
const fmt = (n: number) => String(Math.round(n * 10) / 10);

type Mode = 'lsi' | 'legs';

interface Line { key: string; label: string; get: (p: TrendPoint) => number | null; cls: string; dash?: string }

function niceRange(values: number[], include: number[]): [number, number] {
  const all = [...values, ...include];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1;
  return [Math.max(0, lo - pad), hi + pad];
}

export interface TrendSheetProps {
  title: string;
  series: TrendSeries;
  involved: Side | null;
  onClose: () => void;
}

/** A small chart of one test over the episode, with the numbers in a table underneath (the chart is never the only way to read them). */
export function TrendSheet({ title, series, involved, onClose }: TrendSheetProps) {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const bilateral = series.kind === 'bilateral';
  const [mode, setMode] = useState<Mode>(bilateral && series.points.some((p) => p.lsi !== null) ? 'lsi' : 'legs');
  const [showPeak, setShowPeak] = useState(false);

  const lines: Line[] = useMemo(() => {
    if (!bilateral) return [{ key: 'value', label: title, get: (p) => p.value, cls: 'stroke-[var(--teal-mid)] text-[var(--teal-mid)]' }];
    if (mode === 'lsi') return [{ key: 'lsi', label: 'Symmetry (LSI)', get: (p) => p.lsi, cls: 'stroke-[var(--teal-mid)] text-[var(--teal-mid)]' }];
    const out: Line[] = [
      { key: 'inv', label: involved ? `${involved === 'R' ? 'Right' : 'Left'} (involved)` : 'Involved', get: (p) => p.involved, cls: 'stroke-[var(--teal-mid)] text-[var(--teal-mid)]' },
      { key: 'uninv', label: involved ? `${involved === 'R' ? 'Left' : 'Right'} (healthy)` : 'Other leg', get: (p) => p.uninvolved, cls: 'stroke-[var(--muted)] text-[var(--muted)]', dash: '5 3' },
    ];
    if (showPeak) {
      out.push({ key: 'invPeak', label: 'Involved best trial', get: (p) => p.involvedPeak, cls: 'stroke-[var(--amber-strong)] text-[var(--amber-strong)]', dash: '2 3' });
    }
    return out;
  }, [bilateral, mode, involved, showPeak, title]);

  const xs = series.points.map((p) => p.weeks).filter((w): w is number => w !== null);
  const xLo = xs.length ? Math.min(...xs) : 0;
  const xHi = xs.length ? Math.max(...xs) : 1;
  const xSpan = xHi - xLo || 1;
  const x = (w: number) => PAD.l + ((w - xLo) / xSpan) * (W - PAD.l - PAD.r);

  const plotted = lines.flatMap((l) => series.points.map(l.get)).filter((v): v is number => v !== null);
  const refs: number[] = [];
  if (mode === 'lsi' && bilateral) { refs.push(100); if (series.targetLsi !== null) refs.push(series.targetLsi); }
  if (mode === 'legs' && series.baseline) refs.push(series.baseline.value);
  const [yLo, yHi] = niceRange(plotted.length ? plotted : [0, 1], refs);
  const y = (v: number) => PAD.t + (1 - (v - yLo) / (yHi - yLo)) * (H - PAD.t - PAD.b);

  const unit = bilateral && mode === 'lsi' ? '%' : series.unit;
  // A chart needs two results on different dates; one result is only the table.
  const datesPlotted = new Set(series.points.filter((p) => lines.some((l) => l.get(p) !== null)).map((p) => p.date));
  const hasChart = trendHasLine(series) || datesPlotted.size >= 2;
  const broken = series.segments.length > 1;
  const xLabel = series.origin === 'surgery' ? 'Weeks since surgery' : 'Weeks since the first test';

  // Rendered at the end of <body>: a transformed card higher up would otherwise trap a fixed overlay.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" data-testid="trend-sheet">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={`${title} over time`}
        className="max-h-[92dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold text-[var(--ink)]">{title} over time</h3>
          <Button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-xl">×</Button>
        </div>

        {bilateral && (
          <div role="group" aria-label="What to plot" className="flex flex-wrap gap-2">
            {([['lsi', 'Symmetry %'], ['legs', 'Each leg']] as const).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-label ${mode === id ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white' : 'border-[var(--border)]'}`}
              >
                {label}
              </Button>
            ))}
            {mode === 'legs' && (
              <Button
                type="button"
                aria-pressed={showPeak}
                onClick={() => setShowPeak((v) => !v)}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-label ${showPeak ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white' : 'border-[var(--border)]'}`}
              >
                Show best trial
              </Button>
            )}
          </div>
        )}

        {hasChart ? (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${series.points.length} test${series.points.length === 1 ? '' : 's'}, see the table below`} className="w-full" data-testid="trend-chart">
            {[0, 0.5, 1].map((f) => {
              const v = yLo + f * (yHi - yLo);
              return (
                <g key={f}>
                  <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-[var(--border)]" strokeWidth="0.5" />
                  <text x={PAD.l - 4} y={y(v) + 3} textAnchor="end" className="fill-[var(--muted)]" fontSize="9">{fmt(v)}</text>
                </g>
              );
            })}
            {refs.map((v, i) => (
              <g key={`${v}-${i}`} data-testid={mode === 'lsi' && v === series.targetLsi ? 'trend-target' : mode === 'legs' ? 'trend-baseline' : undefined}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className={mode === 'lsi' && v === 100 ? 'stroke-[var(--border)]' : 'stroke-[var(--amber-strong)]'} strokeWidth="1" strokeDasharray="4 3" />
                <text x={W - PAD.r} y={y(v) - 2} textAnchor="end" className="fill-[var(--muted)]" fontSize="8">
                  {mode === 'legs' ? 'healthy leg before injury' : v === 100 ? '100%' : `target ${v}%`}
                </text>
              </g>
            ))}
            {lines.map((l) =>
              series.segments.map((seg, si) => {
                const pts = seg
                  .map((i) => ({ p: series.points[i]!, v: l.get(series.points[i]!) }))
                  .filter((q): q is { p: TrendPoint; v: number } => q.v !== null && q.p.weeks !== null);
                const d = pts.map((q, k) => `${k === 0 ? 'M' : 'L'}${x(q.p.weeks!).toFixed(1)} ${y(q.v).toFixed(1)}`).join(' ');
                return (
                  <g key={`${l.key}-${si}`} className={l.cls}>
                    {pts.length > 1 && <path d={d} fill="none" strokeWidth="2" strokeDasharray={l.dash} />}
                    {pts.map((q) => (
                      <circle key={q.p.date + q.p.how} cx={x(q.p.weeks!)} cy={y(q.v)} r={q.p.live ? 4 : 3} fill={q.p.live ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth="1.5" />
                    ))}
                  </g>
                );
              }),
            )}
            <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" className="fill-[var(--muted)]" fontSize="9">{xLabel}</text>
            <text x={PAD.l} y={H - 14} textAnchor="start" className="fill-[var(--muted)]" fontSize="8">{xLo}</text>
            <text x={W - PAD.r} y={H - 14} textAnchor="end" className="fill-[var(--muted)]" fontSize="8">{xHi}</text>
          </svg>
        ) : (
          <p className="text-sm text-[var(--muted)]">Not enough results to draw a line yet.</p>
        )}

        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Key">
          {lines.map((l) => <li key={l.key} className={`${l.cls.split(' ').find((c) => c.startsWith('text-'))}`}>● {l.label}{unit ? ` (${unit})` : ''}</li>)}
          {series.points.some((p) => p.live) && <li className="text-[var(--muted)]">○ this visit, not saved yet</li>}
        </ul>

        {broken && (
          <p data-testid="trend-broken" className="text-xs text-[var(--amber-strong)]">
            The line is broken where the tool, position or test condition changed: those results are not compared.
          </p>
        )}

        <table className="w-full text-sm tabular-nums" data-testid="trend-table">
          <caption className="sr-only">{title} results</caption>
          <thead>
            <tr className="text-left text-xs text-[var(--muted)]">
              <th scope="col" className="py-1 pr-2 font-medium">Date</th>
              <th scope="col" className="py-1 pr-2 font-medium">Wk</th>
              {bilateral ? (
                <>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">Involved</th>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">Other</th>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">LSI</th>
                </>
              ) : <th scope="col" className="py-1 pr-2 text-right font-medium">Result</th>}
              <th scope="col" className="py-1 font-medium">Used</th>
            </tr>
          </thead>
          <tbody>
            {[...series.points].reverse().map((p) => (
              <tr key={p.date + p.likeKey + (p.live ? 'live' : '')} className="border-t border-[var(--border)]">
                <td className="py-1 pr-2">{p.live ? 'This visit' : formatDateDM(p.date)}</td>
                <td className="py-1 pr-2">{p.weeks ?? ''}</td>
                {bilateral ? (
                  <>
                    <td className="py-1 pr-2 text-right">{p.involved !== null ? fmt(p.involved) : '–'}</td>
                    <td className="py-1 pr-2 text-right">{p.uninvolved !== null ? fmt(p.uninvolved) : '–'}</td>
                    <td className="py-1 pr-2 text-right">{p.lsi !== null ? `${fmt(p.lsi)}%` : '–'}</td>
                  </>
                ) : <td className="py-1 pr-2 text-right">{p.value !== null ? fmt(p.value) : '–'}</td>}
                <td className="py-1 text-xs text-[var(--muted)]">{p.how || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>,
    document.body,
  );
}
