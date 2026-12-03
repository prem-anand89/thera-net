/**
 * FM Card 2 — History (FM plan rev 3.1, §3 / §4). These are the Core history rows, never copies: still symptomatic
 * rust, residual issues amber, an adherent scar marked, recovered / resolved quiet — the likely culprits to palpate in
 * Card 3. Editable in place (status, residual tags, scar, area, remove with Undo, "+ Add event" creates a Core
 * history row); read-only on a locked note.
 */
import { dmy as formatDate } from '@/domain/assessment/sentences/secondary';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { COMPLAINT_AREA_GROUPS, COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import {
  COMPLAINT_AREA_KEYS,
  RESIDUAL_TAGS,
  type AssessmentPayloadV14,
  type ComplaintAreaKey,
} from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { fmHistoryRows, type FmHistoryRow } from '@/domain/fm/fmHistory';
import {
  addHistoryEvent,
  areaPatch,
  patchHistoryRow,
  recoveryPatch,
  removeHistoryRow,
  type NewHistoryEvent,
} from '@/domain/fm/fmHistoryEdit';
import { sideLetter } from '@/domain/fm/fmPatterns';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';

const TONE: Readonly<Record<FmHistoryRow['tone'], { stripe: string; pill: string }>> = {
  rust: {
    stripe: 'shadow-[inset_4px_0_0_var(--rust)]',
    pill: 'bg-[var(--rust-light)] text-[var(--rust)]',
  },
  amber: {
    stripe: 'shadow-[inset_4px_0_0_var(--amber)]',
    pill: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  },
  quiet: { stripe: '', pill: 'bg-[var(--paper)] text-[var(--muted)]' },
};
const PILLS = [
  { value: 'Full' as const, label: 'Recovered', tone: 'clear' as const },
  { value: 'Partial' as const, label: 'Residual issues', tone: 'caution' as const },
  { value: 'Ongoing' as const, label: 'Still symptomatic', tone: 'concern' as const },
];
const PAIN_STATUS = ['Resolved', 'Ongoing intermittent', 'Ongoing constant'] as const;

const dmy = (d?: string) => formatDate(d) || '—';
const sideOf = (s?: string) =>
  s === 'Left' || s === 'Right' || s === 'Bilateral' ? sideLetter(s) : '';
const selCls = 'rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs';

function AreaSelect({
  label,
  value,
  older,
  disabled,
  onPick,
}: {
  label: string;
  value?: ComplaintAreaKey;
  older?: string;
  disabled?: boolean;
  onPick: (a: ComplaintAreaKey) => void;
}) {
  return (
    <select
      aria-label={label}
      disabled={disabled}
      value={value ?? (older ? '__older' : '')}
      onChange={(e) =>
        e.target.value && e.target.value !== '__older' && onPick(e.target.value as ComplaintAreaKey)
      }
      className={selCls}
    >
      <option value="">Area…</option>
      {older && !value && (
        <option value="__older" disabled>
          {older} (older entry — pick an area)
        </option>
      )}
      {COMPLAINT_AREA_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {COMPLAINT_AREA_KEYS.filter((k) => COMPLAINT_AREAS[k].group === g.key).map((k) => (
            <option key={k} value={k}>
              {COMPLAINT_AREAS[k].label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function FmHistoryCard({
  payload,
  onChange,
  readOnly = true,
  isPhone = false,
}: {
  payload: AssessmentPayloadV14;
  onChange?: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly?: boolean;
  isPhone?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const rows = fmHistoryRows(payload.history);
  const editable = !readOnly && Boolean(onChange);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{
    kind: NewHistoryEvent['kind'];
    area?: ComplaintAreaKey;
    side: string;
    date: string;
    detail: string;
  }>({ kind: 'Injury', side: '', date: '', detail: '' });

  const edit = (fn: (h: AssessmentPayloadV14['history']) => AssessmentPayloadV14['history']) =>
    onChange?.((prev) => {
      const history = fn(prev.history);
      // Adding an event cancels "No relevant history", as in the History section.
      const statements = prev.statements?.noRelevantHistory
        ? { ...prev.statements, noRelevantHistory: undefined }
        : prev.statements;
      return { ...prev, history, ...(statements ? { statements } : {}) };
    });
  const patch = (r: FmHistoryRow, p: Record<string, unknown>) =>
    edit((h) => patchHistoryRow(h, r.ref, p));

  function remove(r: FmHistoryRow) {
    const before = payload.history;
    edit((h) => removeHistoryRow(h, r.ref));
    notifyRemove(`${r.kind.toLowerCase()}${r.detail ? ` — ${r.detail}` : ''}`, () =>
      onChange?.((prev) => ({ ...prev, history: before }))
    );
  }

  const where = (r: FmHistoryRow) => {
    const area = r.area
      ? COMPLAINT_AREAS[r.area].label
      : r.region && r.region !== 'Other'
        ? regionLabel(r.region)
        : (r.region ?? '');
    return [area, sideOf(r.side)].filter(Boolean).join(' · ') || '—';
  };
  const whereCell = (r: FmHistoryRow) =>
    editable ? (
      <AreaSelect
        label={`${r.kind} ${r.ref.index + 1} area`}
        value={r.area}
        older={!r.area && r.region && r.region !== 'Other' ? regionLabel(r.region) : undefined}
        onPick={(a) => patch(r, areaPatch(a))}
      />
    ) : (
      where(r)
    );

  const statusCell = (r: FmHistoryRow) => {
    if (!editable) {
      return (
        <span className="flex flex-wrap items-center gap-1">
          {r.status && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[r.tone].pill}`}
            >
              {r.status}
            </span>
          )}
          {r.residual.map((t) => (
            <span
              key={t}
              className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11.5px]"
            >
              {t}
            </span>
          ))}
          {r.scar && (
            <span className="rounded-full border border-[var(--rust)] px-2 py-0.5 text-[11.5px] text-[var(--rust)]">
              Adherent scar
            </span>
          )}
        </span>
      );
    }
    if (r.kind === 'Past pain') {
      return (
        <select
          aria-label={`${r.kind} ${r.ref.index + 1} status`}
          value={r.status ?? ''}
          onChange={(e) => patch(r, { status: e.target.value || undefined })}
          className={selCls}
        >
          <option value="">Status…</option>
          {PAIN_STATUS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      );
    }
    const rec = r.recovery;
    return (
      <div className="space-y-1">
        <div
          role="group"
          aria-label={`${r.kind} ${r.ref.index + 1} recovery`}
          className="flex flex-wrap gap-1"
        >
          {PILLS.map((p) => (
            <ChipButton
              key={p.value}
              tone={p.tone}
              selected={rec === p.value}
              onClick={() => patch(r, recoveryPatch(p.value, rec))}
            >
              {p.label}
            </ChipButton>
          ))}
        </div>
        <div
          role="group"
          aria-label={`${r.kind} ${r.ref.index + 1} residual`}
          className="flex flex-wrap gap-1"
        >
          <ChipButton
            selected={r.scar}
            onClick={() => patch(r, { adherentScar: r.scar ? undefined : true })}
          >
            Adherent scar
          </ChipButton>
          {(rec === 'Partial' || rec === 'Ongoing') &&
            RESIDUAL_TAGS.map((t) => (
              <ChipButton
                key={t}
                selected={r.residual.includes(t)}
                onClick={() => {
                  const next = r.residual.includes(t)
                    ? r.residual.filter((x) => x !== t)
                    : [...r.residual, t];
                  patch(r, { residual: next.length ? next : undefined });
                }}
              >
                {t}
              </ChipButton>
            ))}
        </div>
      </div>
    );
  };
  const removeBtn = (r: FmHistoryRow) =>
    editable && (
      <Button
        type="button"
        aria-label={`Remove ${r.kind.toLowerCase()} ${r.ref.index + 1}`}
        onClick={() => remove(r)}
        className="min-h-8 min-w-8 rounded-md px-2 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
      >
        ✕
      </Button>
    );

  return (
    <section id="fm-card-history" data-testid="fm-card-history" className="scroll-mt-28 space-y-3">
      <FmCardHeader
        number={2}
        title="History"
        hint="The Core history rows — edits here change History; old injuries and surgeries are the likely places to palpate"
      />
      {rows.length === 0 ? (
        <p
          data-testid="fm-history-empty"
          className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--muted)]"
        >
          No surgeries, injuries or past pain recorded
          {editable ? ' — add one below.' : '. Add them in the History section.'}
        </p>
      ) : isPhone ? (
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div
              key={`${r.ref.list}${r.ref.index}`}
              data-testid="fm-history-row"
              className={`space-y-1.5 rounded-lg border border-[var(--border)] p-2.5 text-[13px] ${TONE[r.tone].stripe}`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <b>{r.kind}</b>
                <span className="text-[var(--muted)]">{whereCell(r)}</span>
                <span className="font-num ml-auto text-xs text-[var(--muted)]">{dmy(r.date)}</span>
                {removeBtn(r)}
              </div>
              {r.detail && <div>{r.detail}</div>}
              {statusCell(r)}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[680px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                {['Type', 'Where', 'Segment', 'Date', 'Diagnosis', 'Status', ''].map((h, i) => (
                  <th
                    key={i}
                    className="whitespace-nowrap border-b border-[var(--border)] px-2.5 py-1.5 font-semibold"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.ref.list}${r.ref.index}`}
                  data-testid="fm-history-row"
                  className={`border-b border-[var(--border)]/60 align-top last:border-b-0 ${TONE[r.tone].stripe}`}
                >
                  <td className="whitespace-nowrap px-2.5 py-2">{r.kind}</td>
                  <td className="whitespace-nowrap px-2.5 py-2">{whereCell(r)}</td>
                  <td className="font-num whitespace-nowrap px-2.5 py-2 font-semibold">
                    {r.segments.join(' / ') || '—'}
                  </td>
                  <td className="font-num whitespace-nowrap px-2.5 py-2 tabular-nums">
                    {dmy(r.date)}
                  </td>
                  <td className="px-2.5 py-2">{r.detail || '—'}</td>
                  <td className="px-2.5 py-2">{statusCell(r)}</td>
                  <td className="px-1 py-2">{removeBtn(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editable && (
        <div className="space-y-2">
          <Button
            type="button"
            aria-expanded={adding}
            onClick={() => setAdding((v) => !v)}
            className="min-h-8 rounded-lg border border-dashed border-[var(--border)] px-3 text-xs font-semibold text-[var(--teal)]"
          >
            + Add event
          </Button>
          {adding && (
            <div
              role="group"
              aria-label="New history event"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] p-2.5"
            >
              <select
                aria-label="Event type"
                value={draft.kind}
                onChange={(e) =>
                  setDraft({ ...draft, kind: e.target.value as NewHistoryEvent['kind'] })
                }
                className={selCls}
              >
                {(['Surgery', 'Injury', 'Past pain'] as const).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <AreaSelect
                label="Event area"
                value={draft.area}
                onPick={(a) => setDraft({ ...draft, area: a })}
              />
              <select
                aria-label="Event side"
                value={draft.side}
                onChange={(e) => setDraft({ ...draft, side: e.target.value })}
                className={selCls}
              >
                <option value="">Side…</option>
                <option value="Left">L</option>
                <option value="Right">R</option>
                <option value="Bilateral">Both</option>
              </select>
              <input
                aria-label="Event year"
                placeholder="Year"
                inputMode="numeric"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className={`${selCls} w-20`}
              />
              <input
                aria-label="Event detail"
                placeholder="Detail (optional)"
                value={draft.detail}
                onChange={(e) => setDraft({ ...draft, detail: e.target.value })}
                className={`${selCls} min-w-40 flex-1`}
              />
              <Button
                type="button"
                disabled={!draft.area}
                onClick={() => {
                  if (!draft.area) return;
                  edit((h) =>
                    addHistoryEvent(h, {
                      kind: draft.kind,
                      area: draft.area as ComplaintAreaKey,
                      side: (draft.side || undefined) as NewHistoryEvent['side'],
                      date: draft.date,
                      detail: draft.detail,
                    })
                  );
                  setDraft({ kind: draft.kind, side: '', date: '', detail: '' });
                  setAdding(false);
                }}
                className="min-h-8 rounded-lg bg-[var(--teal)] px-3 text-xs font-semibold text-white disabled:opacity-40"
              >
                Add
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
