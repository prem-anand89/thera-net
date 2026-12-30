/**
 * FM Card 2 — History (FM plan rev 3.1, §3 / §4). These are the Core history rows, never copies: still symptomatic
 * rust, residual issues amber, an adherent scar marked, recovered / resolved quiet — the likely culprits to palpate in
 * Card 3. Each row reads as one summary line (owner, 2026-12-03); Edit opens it in place (status, residual tags,
 * scar, area, side, date, detail, remove with Undo) and Done closes it. "+ Surgery / + Injury / + Past pain" create a Core history row;
 * read-only on a locked note.
 */
import { dmy as formatDate } from '@/domain/assessment/sentences/secondary';
import { useContext, useState } from 'react';
import { ClinicContext } from '@/app/clinicContext';
import { Button } from '@/components/Button';
import { COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { fmHistoryRows, type FmHistoryRow, type HistoryListKey } from '@/domain/fm/fmHistory';
import {
  addHistoryEvent,
  patchHistoryRow,
  removeHistoryRow,
  type NewHistoryEvent,
} from '@/domain/fm/fmHistoryEdit';
import {
  HISTORY_BADGE_CLS,
  HistoryRowToggle,
  HistorySummaryLine,
  HistoryWhere,
  historyRowHasContent,
} from '../historyRowControls';
import { HistoryEditRow } from '../HistoryEditRow';
import { clinicToday } from '@/domain/clinicRegion';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';

const TONE: Readonly<Record<FmHistoryRow['tone'], { stripe: string; pill: string }>> = {
  rust: {
    stripe: 'shadow-[inset_4px_0_0_var(--rust)]',
    pill: 'bg-[var(--rust-light)] text-[var(--rust-text)]',
  },
  amber: {
    stripe: 'shadow-[inset_4px_0_0_var(--amber)]',
    pill: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  },
  quiet: { stripe: '', pill: 'bg-[var(--paper)] text-[var(--muted)]' },
};
const dmy = (d?: string) => formatDate(d) || '—';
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
  const clinic = useContext(ClinicContext);
  const todayIso = clinicToday(clinic ?? {});
  const sorted = fmHistoryRows(payload.history);
  // The open date picker; rows keep their order until it closes, so a row never jumps while its date is picked.
  const [picking, setPicking] = useState<{ key: string; order: string[] } | null>(null);
  const editable = !readOnly && Boolean(onChange);

  const [openRows, setOpenRows] = useState<Set<string>>(() => new Set());
  const rowKey = (r: FmHistoryRow) => `${r.ref.list}${r.ref.index}`;
  const rows = picking
    ? [...sorted].sort((a, b) => picking.order.indexOf(rowKey(a)) - picking.order.indexOf(rowKey(b)))
    : sorted;
  const keepOpen = (r: FmHistoryRow) =>
    setOpenRows((cur) => (cur.has(rowKey(r)) ? cur : new Set(cur).add(rowKey(r))));
  const close = (r: FmHistoryRow) => {
    setPicking(null);
    setOpenRows((cur) => {
      const next = new Set(cur);
      next.delete(rowKey(r));
      return next;
    });
  };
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

  function addKind(kind: NewHistoryEvent['kind']) {
    const list: HistoryListKey =
      kind === 'Surgery' ? 'surgeries' : kind === 'Injury' ? 'traumas' : 'previousPainHistory';
    const nextIndex = payload.history[list]?.length ?? 0;
    setOpenRows((cur) => new Set(cur).add(`${list}${nextIndex}`));
    setPicking(null);
    edit((h) => addHistoryEvent(h, { kind }));
  }

  function remove(r: FmHistoryRow) {
    const before = payload.history;
    setOpenRows(new Set()); // the indices after it shift
    setPicking(null);
    edit((h) => removeHistoryRow(h, r.ref));
    notifyRemove(`${r.kind.toLowerCase()}${r.detail ? ` — ${r.detail}` : ''}`, () =>
      onChange?.((prev) => ({ ...prev, history: before }))
    );
  }

  const label = (r: FmHistoryRow) => `${r.kind} ${r.ref.index + 1}`;
  const typeBadge = (r: FmHistoryRow) => (
    <span
      className={`rounded-md px-2 py-0.5 text-hint font-bold uppercase tracking-wide ${HISTORY_BADGE_CLS[r.kind]}`}
    >
      {r.kind}
    </span>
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
  /** The open row: the same form as the Core History section. */
  const editor = (r: FmHistoryRow) => (
    <HistoryEditRow
      label={label(r)}
      badge={r.kind}
      badgeCls={HISTORY_BADGE_CLS[r.kind]}
      kind={r.kind}
      row={{ ...r, status: r.kind === 'Past pain' ? r.status : undefined, adherentScar: r.scar }}
      today={todayIso}
      areaAriaLabel={`${label(r)} area`}
      // FM reads segment code first ("CA Wrist"), as the saved row and Card 1 do.
      areaOptionText={(k) => `${COMPLAINT_AREAS[k].segment} ${COMPLAINT_AREAS[k].label}`}
      olderText={
        r.region && r.region !== 'Other'
          ? `${r.segments.join(' / ')} ${regionLabel(r.region)}`.trim()
          : undefined
      }
      detailPlaceholder="Detail (optional)"
      dateOpen={picking?.key === rowKey(r)}
      onDateOpenChange={(open) => {
        keepOpen(r);
        setPicking(open ? { key: rowKey(r), order: rows.map(rowKey) } : null);
      }}
      onPatch={(p) => patch(r, p)}
      onDone={historyRowHasContent(r) ? () => close(r) : undefined}
      onRemove={() => remove(r)}
    />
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
        <div className="flex flex-wrap items-center gap-2">
          {(['Surgery', 'Injury', 'Past pain'] as const).map((kind) => (
            <Button
              key={kind}
              type="button"
              onClick={() => addKind(kind)}
              className="min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
            >
              + {kind}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
