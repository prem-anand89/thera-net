/**
 * FM Card 1 — Segments (FM plan rev 3.1, §4.1; redesigned 2026-12-03). One row per complaint: its segment codes on one
 * line, then its facts once — side, since, trauma, Rec/Con, pain and painful movements — all READ from the Chief
 * complaint (or the concurrent complaint) and written back to it. Adding or removing a segment changes the complaint
 * through the area-picker rules, with Undo. Only Int rows are FM's own.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import { SEGMENT_NAMES } from '@/domain/assessment/bodyChartSegments';
import {
  COMPLAINT_AREA_GROUPS,
  COMPLAINT_AREAS,
  type ComplaintAreaGroup,
} from '@/domain/assessment/complaintAreas';
import { promoteAreaToPrimary } from '@/domain/assessment/complaintSiteEdit';
import type {
  AssessmentPayloadV14,
  ChiefComplaintV14,
  ComplaintAreaKey,
  SinceUnit,
} from '@/domain/assessment/payload';
import {
  addConcurrentArea,
  addPrimaryArea,
  fmComplaintGroups,
  painfulSuggestionGroups,
  setGroupPain,
  setGroupPainful,
  setGroupSeverity,
  removeSegmentFromComplaint,
  segmentAreaOptions,
  segmentsOfGroup,
  setHeadSegment,
  setRowDuration,
  setRowOnset,
  setRowSide,
  unconfirmCarried,
  type FmComplaintGroup,
  type FmRole,
  type FmSegmentRow,
  type FmSeverity,
} from '@/domain/fm/fmBridge';
import {
  readFm,
  restoreFmKeys,
  withFm,
  type FmModuleV1,
  type FmSegment,
} from '@/domain/fm/fmPayload';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';
import { PainfulMovementsCell } from './PainfulMovementsCell';
import { ScoreInput } from './ScoreInput';

const GROUP_LABEL = 'Segment';
const segmentName = (s: FmSegment): string =>
  SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;

/** Onset as Core stores it; the Yes / No in front is what the Trauma column has always meant. */
const ONSET_CHOICES: readonly { key: NonNullable<ChiefComplaintV14['onset']>; label: string }[] = [
  { key: 'Insidious', label: 'No · gradual' },
  { key: 'Flare-up', label: 'No · flare-up' },
  { key: 'Sudden', label: 'Yes · sudden injury' },
  { key: 'Post-Surgical', label: 'Yes · post-surgical' },
];
const DURATION_UNITS: readonly SinceUnit[] = ['days', 'weeks', 'months', 'years'];

const ROLE_HEAD: Readonly<Record<FmRole, { title: string; code: string; stripe: string }>> = {
  SiPa: { title: 'Primary complaint', code: 'SiPa', stripe: 'border-l-[var(--teal)]' },
  PaConc: { title: 'Concurrent complaint', code: 'PaConc', stripe: 'border-l-[var(--amber)]' },
  Int: { title: 'Internal', code: 'Int', stripe: 'border-l-[#8a949b]' },
};
const SEVERITIES: readonly FmSeverity[] = ['Mild', 'Moderate', 'Severe'];
/** A quiet choice in a table cell: reads as text with a caret; the border shows on hover and focus. */
const GHOST =
  'h-8 max-w-full rounded-md border bg-transparent px-1.5 text-label hover:border-[var(--border)] focus:border-[var(--teal)] focus:outline-none disabled:opacity-60';
const ghost = (set: boolean) =>
  `${GHOST} ${set ? 'border-transparent text-[var(--ink)]' : 'border-dashed border-[var(--amber)] text-[var(--amber-strong)]'}`;
const HEADS = [
  'Segments',
  'Side',
  'Since',
  'Trauma',
  'Rec/Con',
  'Pain',
  'Painful movements',
] as const;

export function FmSegmentsCard({
  payload,
  onChange,
  readOnly,
  isPhone = false,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Phone: one block per segment instead of the table. */
  isPhone?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const groups = fmComplaintGroups(payload);
  const fm = readFm(payload);
  const [adding, setAdding] = useState<'SiPa' | 'PaConc' | null>(null);
  const [group, setGroup] = useState<ComplaintAreaGroup>('ll');
  const [chosenSegment, setChosenSegment] = useState<FmSegment | null>(null);
  const [blocked, setBlocked] = useState<{ area: ComplaintAreaKey; why: 'cap' | 'chain' } | null>(
    null
  );
  const [note, setNote] = useState('');
  const [unitDraft, setUnitDraft] = useState<Record<string, SinceUnit>>({});

  function updateFm(fn: (cur: FmModuleV1 | undefined) => FmModuleV1) {
    onChange((prev) => withFm(prev, fn(readFm(prev))));
  }

  /** Applies a complaint change with Undo (restores the complaint and the carried flag). */
  function changeComplaint(
    make: (cc: AssessmentPayloadV14['chiefComplaint']) => AssessmentPayloadV14['chiefComplaint'],
    label: string,
    verb: string
  ) {
    const before = { cc: payload.chiefComplaint, carried: payload.chiefComplaintCarried };
    onChange((prev) => unconfirmCarried({ ...prev, chiefComplaint: make(prev.chiefComplaint) }));
    notifyRemove(
      label,
      () =>
        onChange((prev) => {
          const next = { ...prev, chiefComplaint: before.cc };
          if (before.carried) next.chiefComplaintCarried = before.carried;
          else delete next.chiefComplaintCarried;
          return next;
        }),
      verb
    );
  }

  function closePicker() {
    setAdding(null);
    setChosenSegment(null);
    setBlocked(null);
  }

  function applyArea(area: ComplaintAreaKey) {
    const name = COMPLAINT_AREAS[area].label;
    if (adding === 'PaConc') {
      changeComplaint(
        (cc) => addConcurrentArea(cc, area, crypto.randomUUID()),
        `${name} to the concurrent complaints`,
        'Added'
      );
      closePicker();
      return;
    }
    const result = addPrimaryArea(payload.chiefComplaint, area);
    if (!result.ok) {
      setBlocked({ area, why: result.why });
      return;
    }
    changeComplaint(() => result.chiefComplaint, `${name} to the primary complaint`, 'Added');
    closePicker();
  }

  function pickSegment(segment: FmSegment) {
    const options = segmentAreaOptions(segment);
    if (options.length === 1) applyArea(options[0]);
    else setChosenSegment(segment);
  }

  function removeRow(row: FmSegmentRow) {
    setNote('');
    if (row.role === 'Int') {
      const before = fm;
      updateFm((cur) => ({
        ...cur!,
        segments: (cur?.segments ?? []).filter(
          (e) => !(e.segment === row.segment && e.role === 'Int')
        ),
      }));
      notifyRemove(`${row.segment} (internal)`, () =>
        onChange((prev) => withFm(prev, restoreFmKeys(readFm(prev), before, ['segments'])))
      );
      return;
    }
    const result = removeSegmentFromComplaint(payload.chiefComplaint, row.segment, row.role);
    if (!result.ok) {
      setNote(
        `${COMPLAINT_AREAS[result.bridge].label} joins the other areas — remove the ones beyond it first.`
      );
      return;
    }
    changeComplaint(() => result.chiefComplaint, `${row.segment} from the complaint`, 'Removed');
  }

  const openPicker = (role: 'SiPa' | 'PaConc') => {
    setAdding(role);
    setChosenSegment(null);
    setBlocked(null);
  };
  const isHead = (s: FmSegment) => s === 'CP' || s === 'CP1' || s === 'CP2' || s === 'CP3';
  /** The complaint's segment codes on one line; each can be removed. A radiated-to segment is marked ↗. */
  const codesCell = (g: FmComplaintGroup) => (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {g.rows.map((row) => (
          <span
            key={row.key}
            data-testid="fm-seg-row"
            title={`${segmentName(row.segment)}${row.radiates ? ' · pain radiates here' : ''}`}
            className="inline-flex items-center gap-0.5"
          >
            <span className="font-num text-sm font-semibold tracking-wide">{row.segment}</span>
            {row.radiates && (
              <span className="text-xs text-[var(--muted)]" aria-label="radiates">
                ↗{row.side && row.side !== g.sideRow?.side ? ` ${row.side[0]}` : ''}
              </span>
            )}
            {!readOnly && (
              <Button
                type="button"
                aria-label={`Remove ${row.segment}`}
                onClick={() => removeRow(row)}
                className="inline-flex h-6 w-5 items-center justify-center rounded text-hint text-[#8a949b] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
              >
                ✕
              </Button>
            )}
          </span>
        ))}
        {!readOnly && g.role !== 'Int' && (
          <Button
            type="button"
            onClick={() => openPicker(g.role as 'SiPa' | 'PaConc')}
            className="text-xs font-semibold text-[var(--teal)] hover:underline"
          >
            + Segment
          </Button>
        )}
      </div>
      {g.rows.some((r) => isHead(r.segment)) && !readOnly && (
        <span className="flex gap-1" role="group" aria-label="Head segment">
          {(['CP', 'CP1', 'CP2', 'CP3'] as const).map((c) => (
            <ChipButton
              key={c}
              selected={g.rows.some((r) => r.segment === c)}
              onClick={() => updateFm((cur) => setHeadSegment(cur, c))}
            >
              {c}
            </ChipButton>
          ))}
        </span>
      )}
    </div>
  );
  /** Side, written back to where Core keeps it; a complaint whose segments are all midline has none. */
  const sideCell = (g: FmComplaintGroup) => {
    const row = g.sideRow;
    if (!row) return <span className="text-[var(--muted)]">—</span>;
    return (
      <select
        aria-label={`${g.main.segment} side`}
        disabled={readOnly}
        value={row.side ?? ''}
        onChange={(e) =>
          e.target.value &&
          onChange((prev) =>
            unconfirmCarried(
              setRowSide(prev, row, e.target.value as 'Left' | 'Right' | 'Bilateral')
            )
          )
        }
        className={ghost(Boolean(row.side))}
      >
        {!row.side && <option value="">Not set</option>}
        <option value="Left">Left</option>
        <option value="Right">Right</option>
        <option value="Bilateral">Both</option>
      </select>
    );
  };
  /** Trauma and its onset in one quiet dropdown; it writes the complaint's onset (Gradual / Flare-up / Sudden / Post-surgical). */
  const onsetCell = (g: FmComplaintGroup) => {
    const row = g.main;
    if (readOnly || !row.fromCore)
      return row.trauma === 'Yes' ? (
        <span className="font-semibold text-[var(--amber-strong)]">
          {ONSET_CHOICES.find((o) => o.key === row.onset)?.label ?? 'Yes'}
        </span>
      ) : (
        <span className={row.onset ? '' : 'text-[var(--muted)]'}>
          {ONSET_CHOICES.find((o) => o.key === row.onset)?.label ?? row.trauma ?? '—'}
        </span>
      );
    return (
      <select
        aria-label={`${row.segment} trauma and onset`}
        value={row.onset ?? ''}
        onChange={(e) =>
          e.target.value &&
          onChange((prev) =>
            setRowOnset(prev, row, e.target.value as NonNullable<ChiefComplaintV14['onset']>)
          )
        }
        className={`${ghost(Boolean(row.onset))} ${row.trauma === 'Yes' ? 'font-semibold text-[var(--amber-strong)]' : ''}`}
      >
        {!row.onset && <option value="">Not set</option>}
        {ONSET_CHOICES.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    );
  };
  /** Since: the complaint's exact number and unit, typed here; one worked out from a date stays read-only. */
  const durationCell = (g: FmComplaintGroup) => {
    const row = g.main;
    if (readOnly || !row.fromCore || row.durationDerived) {
      return (
        <>
          {row.duration ?? '—'}
          {row.durationDerived && !readOnly && (
            <span className="block text-xs text-[var(--muted)]">
              from the injury / surgery date
            </span>
          )}
        </>
      );
    }
    const unit = row.durationExact?.unit ?? unitDraft[g.key] ?? 'weeks';
    return (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span className="inline-flex items-center gap-0.5">
          <input
            type="text"
            inputMode="numeric"
            aria-label={`${row.segment} duration`}
            placeholder="–"
            value={row.durationExact?.n ?? ''}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
              const n = digits ? parseInt(digits, 10) : 0;
              onChange((prev) => setRowDuration(prev, row, n > 0 ? { n, unit } : null));
            }}
            className={`font-num h-8 w-10 rounded-md border bg-transparent text-center text-label tabular-nums placeholder:text-[var(--muted)] hover:border-[var(--border)] focus:border-[var(--teal)] focus:outline-none ${row.durationExact || row.duration ? 'border-transparent' : 'border-dashed border-[var(--amber)]'}`}
          />
          <select
            aria-label={`${row.segment} duration unit`}
            value={unit}
            onChange={(e) => {
              const u = e.target.value as SinceUnit;
              setUnitDraft((d) => ({ ...d, [g.key]: u }));
              if (row.durationExact)
                onChange((prev) => setRowDuration(prev, row, { n: row.durationExact!.n, unit: u }));
            }}
            className={`${GHOST} border-transparent px-1`}
          >
            {DURATION_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </span>
        {/* A band without an exact number (older notes) stays visible instead of being squeezed into the field. */}
        {!row.durationExact && row.duration && (
          <span data-testid="fm-duration-band" className="text-xs text-[var(--muted)]">
            recorded: {row.duration}
          </span>
        )}
      </span>
    );
  };
  /** Pain now: the Chief complaint's NRS (or an Int row's own); a concurrent complaint has a severity instead. */
  const painCell = (g: FmComplaintGroup) =>
    g.role === 'PaConc' ? (
      <select
        aria-label={`${g.main.segment} severity`}
        disabled={readOnly}
        value={g.severity ?? ''}
        onChange={(e) =>
          onChange((prev) =>
            unconfirmCarried(
              setGroupSeverity(prev, g, (e.target.value || null) as FmSeverity | null)
            )
          )
        }
        className={ghost(Boolean(g.severity))}
      >
        <option value="">Not set</option>
        {SEVERITIES.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    ) : (
      <ScoreInput
        label={`${g.main.segment} pain`}
        disabled={readOnly}
        value={g.pain}
        onValue={(v) => onChange((prev) => unconfirmCarried(setGroupPain(prev, g, v)))}
      />
    );
  const painfulCell = (g: FmComplaintGroup) => (
    <PainfulMovementsCell
      segment={g.main.segment}
      selected={g.painful}
      groups={painfulSuggestionGroups(payload, g)}
      readOnly={readOnly}
      onChange={(next) => onChange((prev) => unconfirmCarried(setGroupPainful(prev, g, next)))}
    />
  );
  const recConCell = (g: FmComplaintGroup) => (
    <span className={g.main.recCon ? '' : 'text-[var(--muted)]'}>{g.main.recCon ?? '—'}</span>
  );
  const cells = (g: FmComplaintGroup) => [
    codesCell(g),
    sideCell(g),
    durationCell(g),
    onsetCell(g),
    recConCell(g),
    painCell(g),
    painfulCell(g),
  ];
  const groupHead = (g: FmComplaintGroup | null, role: FmRole) => (
    <div className="flex flex-wrap items-center gap-2 px-3 pb-1 pt-2.5">
      <span className="text-sm font-semibold text-[var(--ink)]">{ROLE_HEAD[role].title}</span>
      <span className="font-mono rounded bg-[var(--paper)] px-1.5 text-xs text-[var(--muted)]">
        {ROLE_HEAD[role].code}
      </span>
      {!g && role === 'SiPa' && !readOnly && (
        <Button
          type="button"
          onClick={() => openPicker('SiPa')}
          className="text-xs font-semibold text-[var(--teal)] hover:underline"
        >
          + Segment
        </Button>
      )}
    </div>
  );
  const boxCls = (role: FmRole) =>
    `overflow-hidden rounded-xl border border-l-4 border-[var(--border)] bg-[var(--surface)] ${ROLE_HEAD[role].stripe}`;
  const primaryGroups = groups.filter((g) => g.role === 'SiPa');
  const ordered = [
    ...primaryGroups,
    ...groups.filter((g) => g.role === 'PaConc'),
    ...groups.filter((g) => g.role === 'Int'),
  ];
  const emptyPrimary =
    'No primary segment yet — add one, or record the Chief complaint. Optional: you can go straight to the grid.';

  return (
    <section
      data-testid="fm-card-segments"
      id="fm-card-segments"
      className="space-y-3 scroll-mt-28"
    >
      <FmCardHeader
        number={1}
        title="Segments"
        hint="One row per complaint. Side, since, trauma, pain and movements are the complaint's own — a change here changes the Chief complaint"
      />

      {primaryGroups.length === 0 && (
        <section
          data-testid="fm-group-SiPa"
          aria-label="Primary complaint"
          className={boxCls('SiPa')}
        >
          {groupHead(null, 'SiPa')}
          <p className="px-3 pb-3 text-label text-[var(--muted)]">{emptyPrimary}</p>
        </section>
      )}

      {ordered.map((g, i) => (
        <section
          key={g.key}
          data-testid={`fm-group-${g.role}`}
          aria-label={ROLE_HEAD[g.role].title}
          className={boxCls(g.role)}
        >
          {groupHead(g, g.role)}
          {isPhone ? (
            // Phone: the same facts stacked, two to a line (owner, 2026-12-03).
            <div className="space-y-3 px-3 pb-3">
              {codesCell(g)}
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                {HEADS.slice(1, 6).map((h, k) => (
                  <div key={h} className="min-w-0">
                    <dt className="text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                      {h}
                    </dt>
                    <dd className="m-0 text-sm">{cells(g)[k + 1]}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <div className="text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Painful movements
                </div>
                {painfulCell(g)}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-label">
                <colgroup>
                  <col className="w-[150px]" />
                  <col className="w-[92px]" />
                  <col className="w-[128px]" />
                  <col className="w-[160px]" />
                  <col className="w-[72px]" />
                  <col className="w-[104px]" />
                  <col />
                </colgroup>
                <thead className={i === 0 ? '' : 'sr-only'}>
                  <tr className="text-left text-hint uppercase tracking-wide">
                    {HEADS.map((h) => (
                      <th
                        key={h}
                        scope="col"
                        className="border-b border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)]"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="align-top">
                    {cells(g).map((c, k) => (
                      <td key={HEADS[k]} className="px-3 py-2">
                        {c}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => openPicker('PaConc')}
            className="min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
          >
            + Add concurrent
          </Button>
        </div>
      )}

      {note && (
        <p role="status" data-testid="fm-seg-note" className="text-xs text-[var(--muted)]">
          {note}
        </p>
      )}

      {adding && !readOnly && (
        <div
          data-testid="fm-seg-picker"
          className="space-y-2 rounded-lg border border-dashed border-[var(--teal)] bg-[var(--teal-light)]/40 p-2.5"
        >
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={`${GROUP_LABEL} picker`}
          >
            <span className="text-xs font-semibold text-[var(--ink)]">
              Add to {adding === 'SiPa' ? 'primary' : 'concurrent'}:
            </span>
            {COMPLAINT_AREA_GROUPS.map((g) => (
              <ChipButton
                key={g.key}
                selected={group === g.key}
                onClick={() => {
                  setGroup(g.key);
                  setChosenSegment(null);
                }}
              >
                {g.label}
              </ChipButton>
            ))}
            <Button
              type="button"
              onClick={closePicker}
              className="ml-auto px-2 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Cancel
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {segmentsOfGroup(group).map((s) => (
              <ChipButton key={s} selected={chosenSegment === s} onClick={() => pickSegment(s)}>
                <span className="font-num">{s}</span> {segmentName(s)}
              </ChipButton>
            ))}
          </div>
          {chosenSegment && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Which area"
            >
              <span className="text-xs">
                <b className="font-num">{chosenSegment}</b> covers several areas — which one?
              </span>
              {segmentAreaOptions(chosenSegment).map((a) => (
                <ChipButton key={a} selected={false} onClick={() => applyArea(a)}>
                  {COMPLAINT_AREAS[a].label}
                </ChipButton>
              ))}
            </div>
          )}
          {blocked && (
            <div
              role="alert"
              data-testid="fm-seg-blocked"
              className="space-y-1.5 rounded-md border border-[var(--amber)]/50 bg-[var(--amber-light)] px-2.5 py-2 text-xs"
            >
              <p>
                {blocked.why === 'chain'
                  ? `${COMPLAINT_AREAS[blocked.area].label} is not next to the primary complaint's areas. One complaint covers neighbouring areas only.`
                  : 'One complaint covers at most 3 segments.'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  onClick={() => {
                    const area = blocked.area;
                    changeComplaint(
                      (cc) => addConcurrentArea(cc, area, crypto.randomUUID()),
                      `${COMPLAINT_AREAS[area].label} to the concurrent complaints`,
                      'Added'
                    );
                    closePicker();
                  }}
                  className="rounded-full border border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                >
                  Add as secondary complaint
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const area = blocked.area;
                    changeComplaint(
                      (cc) => promoteAreaToPrimary(cc, area, crypto.randomUUID()),
                      'the previous primary complaint to secondary',
                      'Moved'
                    );
                    closePicker();
                  }}
                  className="rounded-full border border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                >
                  Make it the primary
                </Button>
                <Button
                  type="button"
                  onClick={() => setBlocked(null)}
                  className="px-1 text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
