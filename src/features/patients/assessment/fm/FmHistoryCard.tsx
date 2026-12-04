/**
 * FM Card 2 — History (FM plan rev 3.1, §3 / §4). These are the Core history rows, never copies: still symptomatic
 * rust, residual issues amber, an adherent scar marked, recovered / resolved quiet — the likely culprits to palpate in
 * Card 3. Each row reads as one summary line (owner, 2026-12-03); Edit opens it in place (status, residual tags,
 * scar, area, side, date, detail, remove with Undo) and Done closes it. "+ Add event" creates a Core history row;
 * read-only on a locked note.
 */
import { dmy as formatDate } from '@/domain/assessment/sentences/secondary';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { COMPLAINT_AREA_GROUPS, COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import {
  COMPLAINT_AREA_KEYS,
  type AssessmentPayloadV14,
  type ComplaintAreaKey,
} from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { fmHistoryRows, type FmHistoryRow } from '@/domain/fm/fmHistory';
import {
  addHistoryEvent,
  areaPatch,
  patchHistoryRow,
  removeHistoryRow,
  type NewHistoryEvent,
} from '@/domain/fm/fmHistoryEdit';
import { sideLetter } from '@/domain/fm/fmPatterns';
import {
  HISTORY_BADGE_CLS,
  HistoryOutcomeLine,
  HistoryRowToggle,
  HistorySidePills,
  HistorySummaryLine,
  HistoryWhere,
  historyRowHasContent,
} from '../historyRowControls';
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
const dmy = (d?: string) => formatDate(d) || '—';
const sideOf = (s?: string) =>
  s === 'Left' || s === 'Right' || s === 'Bilateral' ? sideLetter(s) : '';
const selCls = 'rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs';

const PARTIAL_DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** A year, year-month or full date, edited in place: saved when it is valid (or emptied), put back otherwise. */
function DateField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value?: string;
  onCommit: (d: string | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value ?? '';
  const commit = () => {
    if (draft === null) return;
    const t = draft.trim();
    if (t === '') onCommit(undefined);
    else if (PARTIAL_DATE.test(t)) onCommit(t);
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      placeholder="YYYY-MM"
      inputMode="numeric"
      maxLength={10}
      value={shown}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={`${selCls} font-num w-24 tabular-nums`}
    />
  );
}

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
              {COMPLAINT_AREAS[k].label} · {COMPLAINT_AREAS[k].segment}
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

  const [openRows, setOpenRows] = useState<Set<string>>(() => new Set());
  const rowKey = (r: FmHistoryRow) => `${r.ref.list}${r.ref.index}`;
  const keepOpen = (r: FmHistoryRow) =>
    setOpenRows((cur) => (cur.has(rowKey(r)) ? cur : new Set(cur).add(rowKey(r))));
  const close = (r: FmHistoryRow) =>
    setOpenRows((cur) => {
      const next = new Set(cur);
      next.delete(rowKey(r));
      return next;
    });
  const isEditing = (r: FmHistoryRow) =>
    editable && (openRows.has(rowKey(r)) || !historyRowHasContent(r));

  const edit = (fn: (h: AssessmentPayloadV14['history']) => AssessmentPayloadV14['history']) =>
    onChange?.((prev) => {
      const history = fn(prev.history);
      // Adding an event cancels "No relevant history", as in the History section.
      const statements = prev.statements?.noRelevantHistory
        ? { ...prev.statements, noRelevantHistory: undefined }
        : prev.statements;
      return { ...prev, history, ...(statements ? { statements } : {}) };
    });
  const patch = (r: FmHistoryRow, p: Record<string, unknown>) => {
    keepOpen(r);
    edit((h) => patchHistoryRow(h, r.ref, p));
  };

  function remove(r: FmHistoryRow) {
    const before = payload.history;
    setOpenRows(new Set()); // the indices after it shift
    edit((h) => removeHistoryRow(h, r.ref));
    notifyRemove(`${r.kind.toLowerCase()}${r.detail ? ` — ${r.detail}` : ''}`, () =>
      onChange?.((prev) => ({ ...prev, history: before }))
    );
  }

  const where = (r: FmHistoryRow) => {
    // One column: the area and the FM segment(s) it falls on, e.g. "Knee · GE" (an older region-only row lists both).
    const area = r.area
      ? COMPLAINT_AREAS[r.area].label
      : r.region && r.region !== 'Other'
        ? regionLabel(r.region)
        : (r.region ?? '');
    return area ? (r.segments.length ? `${area} · ${r.segments.join(' / ')}` : area) : '—';
  };
  const whereCell = (r: FmHistoryRow) =>
    editable ? (
      <AreaSelect
        label={`${r.kind} ${r.ref.index + 1} area`}
        value={r.area}
        older={
          !r.area && r.region && r.region !== 'Other'
            ? `${regionLabel(r.region)} · ${r.segments.join(' / ')}`
            : undefined
        }
        onPick={(a) => patch(r, areaPatch(a))}
      />
    ) : (
      where(r)
    );

  const label = (r: FmHistoryRow) => `${r.kind} ${r.ref.index + 1}`;
  const typeBadge = (r: FmHistoryRow) => (
    <span
      className={`rounded-md px-2 py-0.5 text-hint font-bold uppercase tracking-wide ${HISTORY_BADGE_CLS[r.kind]}`}
    >
      {r.kind}
    </span>
  );
  const sideCell = (r: FmHistoryRow) =>
    editable ? (
      <select
        aria-label={`${label(r)} side`}
        value={r.side ?? ''}
        onChange={(e) => patch(r, { side: e.target.value || undefined })}
        className={selCls}
      >
        <option value="">Side…</option>
        <option value="Left">Left</option>
        <option value="Right">Right</option>
        <option value="Bilateral">Both</option>
        <option value="N/A">Central</option>
      </select>
    ) : (
      sideOf(r.side) || '—'
    );
  const dateCell = (r: FmHistoryRow) =>
    editable ? (
      <DateField
        label={`${label(r)} date`}
        value={r.date}
        onCommit={(d) => patch(r, { date: d })}
      />
    ) : (
      dmy(r.date)
    );
  const detailInput = (r: FmHistoryRow) => (
    <input
      aria-label={`${label(r)} detail`}
      placeholder="Detail (optional)"
      value={r.detail ?? ''}
      onChange={(e) => patch(r, { detail: e.target.value || undefined })}
      className={`${selCls} w-full min-w-0`}
    />
  );
  /** Detail and, under it, the outcome pills (only while the row is open). */
  const detailCell = (r: FmHistoryRow) => (
    <div className="space-y-1.5">
      {detailInput(r)}
      <HistoryOutcomeLine
        kind={r.kind}
        label={label(r)}
        recovery={r.recovery}
        status={r.status}
        scar={r.scar}
        residual={r.residual}
        onPatch={(patchValue) => patch(r, patchValue)}
      />
    </div>
  );
  const summary = (r: FmHistoryRow) => (
    <HistorySummaryLine
      detail={r.detail}
      recovery={r.recovery}
      status={r.status}
      residual={r.residual}
      scar={r.scar}
    />
  );
  const toggle = (r: FmHistoryRow) =>
    editable && (
      <HistoryRowToggle
        label={label(r)}
        editing={isEditing(r)}
        onToggle={() => (isEditing(r) ? close(r) : keepOpen(r))}
      />
    );
  /** The open row: every field in one wrapped line, the detail and its pills below. */
  const editor = (r: FmHistoryRow) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {typeBadge(r)}
        {whereCell(r)}
        {sideCell(r)}
        {dateCell(r)}
        <span className="ml-auto flex items-center gap-1">
          {removeBtn(r)}
          {historyRowHasContent(r) && toggle(r)}
        </span>
      </div>
      {detailCell(r)}
    </div>
  );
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
    <section id="fm-card-history" data-testid="fm-card-history" className="scroll-mt-[var(--fm-anchor-mt,11rem)] space-y-3">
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
          No surgeries, injuries or past pain recorded (optional)
          {editable ? ' — add one below.' : '. Add them in the History section.'}
        </p>
      ) : isPhone ? (
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div
              key={rowKey(r)}
              data-testid="fm-history-row"
              className={`space-y-1.5 rounded-lg border border-[var(--border)] p-2.5 text-label ${TONE[r.tone].stripe}`}
            >
              {isEditing(r) ? (
                editor(r)
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {typeBadge(r)}
                    <HistoryWhere
                      area={r.area}
                      region={r.region}
                      side={r.side}
                      segments={r.segments}
                    />
                    <span className="font-num text-xs tabular-nums text-[var(--muted)]">
                      {r.date ? dmy(r.date) : ''}
                    </span>
                    <span className="ml-auto">{toggle(r)}</span>
                  </div>
                  {summary(r)}
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[720px] table-fixed border-collapse text-label">
            <colgroup>
              <col className="w-[96px]" />
              <col className="w-[190px]" />
              <col className="w-[104px]" />
              <col />
              <col className="w-[72px]" />
            </colgroup>
            <thead>
              <tr className="text-left text-hint uppercase tracking-wide text-[var(--muted)]">
                {['Type', 'Where', 'When', 'What happened', ''].map((h, i) => (
                  <th
                    key={i}
                    scope="col"
                    className="whitespace-nowrap border-b border-[var(--border)] px-3 py-1.5 font-semibold"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={rowKey(r)}
                  data-testid="fm-history-row"
                  className={`border-b border-[var(--border)]/60 align-middle last:border-b-0 ${TONE[r.tone].stripe} ${isEditing(r) ? 'bg-[#fbfbfa]' : ''}`}
                >
                  {isEditing(r) ? (
                    <td colSpan={5} className="px-3 py-2.5">
                      {editor(r)}
                    </td>
                  ) : (
                    <>
                      <td className="px-3 py-2">{typeBadge(r)}</td>
                      <td className="px-3 py-2">
                        <HistoryWhere
                          area={r.area}
                          region={r.region}
                          side={r.side}
                          segments={r.segments}
                        />
                      </td>
                      <td className="font-num px-3 py-2 tabular-nums text-[var(--muted)]">
                        {r.date ? dmy(r.date) : '—'}
                      </td>
                      <td className="px-3 py-2">{summary(r)}</td>
                      <td className="px-2 py-2 text-right">{toggle(r)}</td>
                    </>
                  )}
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
            className="min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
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
              <HistorySidePills
                label="Event"
                value={draft.side || undefined}
                onPick={(side) => setDraft({ ...draft, side: side ?? '' })}
              />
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
