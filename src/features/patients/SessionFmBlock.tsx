/**
 * The FM block of a session note (FM plan rev 3.1, §6): opens by itself when the episode's latest assessment holds FM
 * points; invisible otherwise. Today's points (a compact grid of the planned segments and only the planes in use,
 * remaining first, last visit's grade beside each point), "+ Point", Mo/Ve before / after, the whole-visit response,
 * and "Open full grid". Card 1, Card 2 and Level 3 are assessment work: new segments or history mean a re-assessment.
 */
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { SEGMENT_NAMES } from '@/domain/assessment/bodyChartSegments';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { clearCell, gradeTone, type EarlierVisit } from '@/domain/fm/fmGrid';
import { SESSION_RESPONSE_OPTIONS, type SessionResponse } from '@/domain/sessionNote';
import { followUpRows, type FollowUpRow } from '@/domain/fm/fmFollowUp';
import { moVeChange, moVeRows, setMoVe } from '@/domain/fm/fmMoVe';
import { sideLetter } from '@/domain/fm/fmPatterns';
import { cellKey, FM_PLANES, FM_SEGMENTS, readFm, type FmCell, type FmModuleV1, type FmPlane, type FmSegment, type FmSide } from '@/domain/fm/fmPayload';
import { PV_GRADE_CLS } from '@/features/patients/assessment/assessmentColours';
import { useUndoRemove } from '@/features/patients/assessment/AssessmentRefinements';
import { FmPvGrid } from '@/features/patients/assessment/fm/FmPvGrid';
import { popoverPosition, PvPopover, sideWord, type PvPoint } from '@/features/patients/assessment/fm/PvPopover';

const STATUS: Readonly<Record<FollowUpRow['status'], { label: string; cls: string }>> = {
  remaining: { label: 'remaining', cls: 'text-[var(--amber-strong)] font-bold uppercase tracking-wide text-[10.5px]' },
  treated: { label: 'treated', cls: 'text-[var(--muted)] text-xs' },
  cleared: { label: 'cleared', cls: 'text-[var(--moss-strong)] font-semibold text-xs' },
};

export function SessionFmBlock({
  patientId,
  plan,
  earlier,
  assessment,
  fm,
  onFmChange,
  response,
  onResponse,
  readOnly,
  isProgressReview,
  isPhone = false,
}: {
  patientId: string;
  /** The episode's latest FM assessment (the plan). */
  plan: FmModuleV1 | undefined;
  earlier: readonly EarlierVisit[];
  /** That assessment (its complaint and history feed the full grid's rows and suggestions). */
  assessment: AssessmentPayloadV14 | null;
  /** Today's FM data (the session note's own). */
  fm: FmModuleV1 | undefined;
  onFmChange: (next: FmModuleV1 | undefined) => void;
  /** The session note's own response field (shown in Intervention too). */
  response: SessionResponse | null | undefined;
  onResponse: (value: SessionResponse | null) => void;
  readOnly: boolean;
  isProgressReview: boolean;
  isPhone?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const [fullGrid, setFullGrid] = useState(isProgressReview);
  const [adding, setAdding] = useState(false);
  const [extra, setExtra] = useState<PvPoint[]>([]);
  const [draft, setDraft] = useState<PvPoint>({ segment: 'GE', side: 'Right', plane: 'La' });
  const [picked, setPicked] = useState<{ point: PvPoint; top: number; left: number } | null>(null);

  const rows = followUpRows(plan, earlier, fm);
  const known = new Set(rows.map((r) => cellKey(r.point)));
  const pending = extra.filter((p) => !known.has(cellKey(p))).map((p) => ({ point: p, status: 'remaining' as const, planned: false })) as FollowUpRow[];
  const all = [...rows, ...pending];
  const planes = FM_PLANES.filter((pl) => all.some((r) => r.point.plane === pl));
  const bySeg = new Map<string, FollowUpRow[]>();
  for (const r of all) bySeg.set(`${r.point.segment}|${r.point.side}`, [...(bySeg.get(`${r.point.segment}|${r.point.side}`) ?? []), r]);
  const todayCells = new Map((fm?.cells ?? []).map((c) => [cellKey(c), c]));

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) => {
    const next = fn(fm);
    onFmChange(Object.keys(next).length > 1 ? next : undefined);
  };
  const name = (s: FmSegment) => SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;

  // Mo/Ve: the assessment's key movements (up to 3), before / after today.
  const keyMoves = assessment ? moVeRows(assessment).slice(0, 3) : [];
  const todayMove = new Map((fm?.moVe ?? []).map((m) => [`${m.segment}|${m.side ?? ''}|${m.movement.trim().toLowerCase()}`, m]));
  const numField = (m: (typeof keyMoves)[number], which: 'pre' | 'post') => {
    const key = `${m.segment}|${m.side ?? ''}|${m.movement.trim().toLowerCase()}`;
    const v = todayMove.get(key)?.[which];
    return (
      <input
        type="number"
        min={0}
        max={10}
        inputMode="numeric"
        aria-label={`${m.segment} ${m.movement} ${which === 'pre' ? 'before' : 'after'} today`}
        disabled={readOnly}
        value={v ?? ''}
        onChange={(e) => update((cur) => setMoVe(cur, { segment: m.segment, side: m.side, movement: m.movement, fromCard1: false }, { [which]: e.target.value.trim() === '' ? null : Number(e.target.value) }))}
        className="font-num h-9 w-14 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-[15px] font-semibold tabular-nums disabled:opacity-60"
      />
    );
  };

  const adapter: AssessmentPayloadV14 = { ...(assessment ?? emptyPayloadV14()), modules: { fm: (fm ?? { version: '1.0' }) as never } };

  const cellBtn = (r: FollowUpRow) => {
    const t = todayCells.get(cellKey(r.point));
    const cur = t?.post ?? t?.grade;
    return (
      <div className="flex flex-col items-center gap-0.5">
        <button
          type="button"
          data-pv-cell=""
          disabled={readOnly}
          aria-label={`${r.point.segment} ${sideWord(r.point.side)} ${r.point.plane}, ${t?.grade ? `grade ${t.grade}${t.treated ? ', treated' : ''}${t.post !== undefined ? `, after treatment ${t.post}` : ''}` : 'not graded'}`}
          aria-haspopup="dialog"
          onClick={(e) => setPicked({ point: r.point, ...popoverPosition(e.currentTarget, isPhone) })}
          className={`font-num relative grid ${isPhone ? 'h-10 w-11' : 'h-[34px] w-10'} place-items-center rounded text-[13px] font-semibold tabular-nums ${cur !== undefined ? PV_GRADE_CLS[gradeTone(cur)] : 'border border-dashed border-[var(--border)]'} disabled:opacity-60`}
        >
          {t?.post !== undefined && <span className="absolute left-1 top-0.5 text-[9px] leading-none opacity-75">{t.grade}</span>}
          {cur}
          {t?.treated && <span className="absolute right-1 top-0.5 text-[10px] font-extrabold leading-none text-[var(--teal-strong)]">✓</span>}
        </button>
        {r.last && <span className="font-num text-[10.5px] text-[var(--muted)]" title={`Last visit ${r.last.date}`}>last {r.last.grade}</span>}
      </div>
    );
  };

  return (
    <section data-testid="session-fm-block" aria-label="Fascial Manipulation" className="space-y-3 rounded-xl border border-[var(--teal)]/50 bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className="font-display text-[15px] font-semibold text-[var(--teal-strong)]">Fascial Manipulation</h3>
        <span className="text-xs text-[var(--muted)]">from the assessment's plan · remaining points first</span>
      </div>

      {all.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">No planned points yet. Use “+ Point” to record what you palpate today.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full border-collapse text-[13px]" aria-label="Today's FM points">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                <th className="px-2.5 py-1.5 font-semibold">Segment</th>
                {planes.map((pl) => <th key={pl} className="px-1.5 py-1.5 text-center font-semibold">{pl}</th>)}
                <th className="px-2.5 py-1.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...bySeg.values()].map((list) => {
                const first = list[0];
                const st = list.every((r) => r.status === 'cleared') ? 'cleared' : list.some((r) => r.status === 'remaining') ? 'remaining' : 'treated';
                return (
                  <tr key={`${first.point.segment}${first.point.side}`} data-testid="session-fm-row" className="border-b border-[var(--border)]/60 last:border-b-0">
                    <td className="whitespace-nowrap px-2.5 py-1.5"><b className="font-num">{first.point.segment}</b> {sideLetter(first.point.side)} <span className="text-xs text-[var(--muted)]">{name(first.point.segment)}</span></td>
                    {planes.map((pl) => {
                      const r = list.find((x) => x.point.plane === pl);
                      return <td key={pl} className="px-1 py-1 text-center">{r ? cellBtn(r) : null}</td>;
                    })}
                    <td className="px-2.5"><span className={STATUS[st].cls}>{STATUS[st].label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button type="button" aria-expanded={adding} onClick={() => setAdding((v) => !v)} className="min-h-8 rounded-lg border border-dashed border-[var(--border)] px-3 font-semibold text-[var(--teal)]">+ Point</Button>
          {adding && (
            <span role="group" aria-label="New point" className="flex flex-wrap items-center gap-1.5">
              <select aria-label="Segment" value={draft.segment} onChange={(e) => setDraft({ ...draft, segment: e.target.value as FmSegment })} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
                {FM_SEGMENTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select aria-label="Side" value={draft.side} onChange={(e) => setDraft({ ...draft, side: e.target.value as FmSide })} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
                <option value="Right">R</option>
                <option value="Left">L</option>
              </select>
              <select aria-label="Plane" value={draft.plane} onChange={(e) => setDraft({ ...draft, plane: e.target.value as FmPlane })} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">
                {FM_PLANES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <Button type="button" onClick={() => { setExtra((e) => [...e, draft]); setAdding(false); }} className="min-h-8 rounded-lg bg-[var(--teal)] px-3 font-semibold text-white">Add</Button>
            </span>
          )}
          <Button type="button" aria-expanded={fullGrid} onClick={() => setFullGrid((v) => !v)} className="min-h-8 rounded-lg border border-[var(--teal)] px-3 font-semibold text-[var(--teal)]">
            {fullGrid ? 'Close full grid' : 'Open full grid'}
          </Button>
          <span className="text-[var(--muted)]">full grid with earlier visits{isProgressReview ? ' · open by default on a progress review' : ''}</span>
        </div>
      )}

      {fullGrid && (
        <FmPvGrid
          payload={adapter}
          onChange={(u) => onFmChange(readFm(u(adapter)))}
          readOnly={readOnly}
          earlier={earlier}
          density={isPhone ? 'phone' : 'desktop'}
        />
      )}

      {keyMoves.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[420px] border-collapse text-[13px]" aria-label="Mo/Ve today">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                {['Mo/Ve', 'Movement', 'Before', 'After', 'Change'].map((h) => <th key={h} className="px-2.5 py-1.5 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {keyMoves.map((m) => {
                const t = todayMove.get(`${m.segment}|${m.side ?? ''}|${m.movement.trim().toLowerCase()}`);
                const d = moVeChange({ pre: t?.pre, post: t?.post });
                return (
                  <tr key={m.key} data-testid="session-fm-move" className="border-b border-[var(--border)]/60 last:border-b-0">
                    <td className="whitespace-nowrap px-2.5 py-1.5"><b className="font-num">{m.segment}</b> {sideLetter(m.side)}</td>
                    <td className="px-2.5 py-1.5">{m.movement}{m.post !== undefined && <span className="ml-1 text-xs text-[var(--muted)]">(last {m.post})</span>}</td>
                    <td className="px-2.5 py-1.5">{numField(m, 'pre')}</td>
                    <td className="px-2.5 py-1.5">{numField(m, 'post')}</td>
                    <td className={`font-num px-2.5 py-1.5 font-semibold tabular-nums ${d === undefined ? 'text-[var(--muted)]' : d < 0 ? 'text-[var(--moss-strong)]' : d > 0 ? 'text-[var(--rust)]' : 'text-[var(--muted)]'}`}>{d === undefined ? '—' : d > 0 ? `+${d}` : d === 0 ? '0' : `−${Math.abs(d)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-[var(--muted)]">Response</span>
        {SESSION_RESPONSE_OPTIONS.map((o) => (
          <Button
            key={o.value}
            type="button"
            disabled={readOnly}
            aria-pressed={response === o.value}
            onClick={() => onResponse(response === o.value ? null : o.value)}
            className={`min-h-8 rounded-full border px-3 text-xs font-medium ${response === o.value ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'}`}
          >
            {o.label}
          </Button>
        ))}
      </div>

      <p className="border-t border-dashed border-[var(--border)] pt-2.5 text-[12.5px] text-[var(--muted)]">
        New painful segment or history? Segments and history are edited in an assessment —{' '}
        <Link to="/patients/$patientId/notes/new" params={{ patientId }} className="font-semibold text-[var(--teal)] hover:underline">
          start a re-assessment
        </Link>
        .
      </p>

      {picked && (
        <PvPopover
          point={picked.point}
          cell={todayCells.get(cellKey(picked.point)) as FmCell | undefined}
          top={picked.top}
          left={picked.left}
          isPhone={isPhone}
          update={update}
          onClear={() => {
            const before = fm;
            update((cur) => clearCell(cur, picked.point));
            setPicked(null);
            notifyRemove(`${picked.point.segment} ${sideWord(picked.point.side)} ${picked.point.plane}`, () => onFmChange(before));
          }}
          onClose={() => setPicked(null)}
        />
      )}
    </section>
  );
}
