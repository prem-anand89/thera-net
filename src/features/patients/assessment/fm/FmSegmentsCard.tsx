/**
 * FM Card 1 — Segments (FM plan rev 3.1, §4.1). The rows are READ from the Chief complaint (never copied); adding or
 * removing one changes the complaint through the area-picker rules, with Undo. VRS and painful movements are FM-only.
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
import type { AssessmentPayloadV14, ChiefComplaintV14, ComplaintAreaKey, SinceUnit } from '@/domain/assessment/payload';
import {
  addConcurrentArea,
  addPrimaryArea,
  fmSegmentRows,
  painfulSuggestions,
  patchSegmentExtra,
  removeSegmentFromComplaint,
  segmentAreaOptions,
  isMidlineSegment,
  segmentsOfGroup,
  setHeadSegment,
  setRowDuration,
  setRowOnset,
  setRowSide,
  unconfirmCarried,
  type FmRole,
  type FmSegmentRow,
} from '@/domain/fm/fmBridge';
import { readFm, withFm, type FmModuleV1, type FmSegment } from '@/domain/fm/fmPayload';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';
import { ScoreInput } from './ScoreInput';

const GROUP_LABEL = 'Segment';
const segmentName = (s: FmSegment): string =>
  SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;

/** Card 1 column bands (owner, 2026-12-03): grey = read from the Chief complaint, teal = FM's own entries. */
const CORE_COL = 'bg-[#f8f8f7]';
const CORE_CELL = 'bg-[#f8f8f7] text-[#4b5257]';
const FM_COL = 'bg-[var(--teal-mist)] text-[var(--teal-strong)]';

/** Onset as Core stores it; the Yes / No in front is what the Trauma column has always meant. */
const ONSET_CHOICES: readonly { key: NonNullable<ChiefComplaintV14['onset']>; label: string }[] = [
  { key: 'Insidious', label: 'No · gradual' },
  { key: 'Flare-up', label: 'No · flare-up' },
  { key: 'Sudden', label: 'Yes · sudden injury' },
  { key: 'Post-Surgical', label: 'Yes · post-surgical' },
];
const DURATION_UNITS: readonly SinceUnit[] = ['days', 'weeks', 'months', 'years'];

const ROLE_HEAD: Readonly<Record<FmRole, { title: string; note: string }>> = {
  SiPa: { title: 'Primary · SiPa', note: 'neighbouring segments only' },
  PaConc: { title: 'Concurrent · PaConc', note: 'creates a secondary complaint' },
  Int: { title: 'Internal · Int', note: 'FM only' },
};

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
  const rows = fmSegmentRows(payload);
  const fm = readFm(payload);
  const [adding, setAdding] = useState<'SiPa' | 'PaConc' | null>(null);
  const [group, setGroup] = useState<ComplaintAreaGroup>('ll');
  const [chosenSegment, setChosenSegment] = useState<FmSegment | null>(null);
  const [blocked, setBlocked] = useState<{ area: ComplaintAreaKey; why: 'cap' | 'chain' } | null>(
    null
  );
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState<Record<string, string>>({});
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
      notifyRemove(`${row.segment} (internal)`, () => onChange((prev) => withFm(prev, before)));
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

  const groupHead = (role: FmRole) => (
    <>
      <span className="mr-2 text-xs font-semibold text-[var(--teal-strong)]">
        {ROLE_HEAD[role].title}
      </span>
      {!readOnly && role !== 'Int' && (
        <Button
          type="button"
          onClick={() => {
            setAdding(role);
            setChosenSegment(null);
            setBlocked(null);
          }}
          className="mr-2 rounded-full border border-dashed border-[var(--teal)] px-2 text-[11px] font-semibold leading-5 text-[var(--teal)] hover:bg-[var(--teal-light)]"
        >
          + Add segment
        </Button>
      )}
      <span className="text-[11px] text-[var(--muted)]">{ROLE_HEAD[role].note}</span>
    </>
  );
  const emptyText = (role: FmRole) =>
    role === 'SiPa' ? 'No primary segment yet — add one, or record the Chief complaint. Optional: you can go straight to the grid.' : 'None.';
  const segCell = (row: FmSegmentRow) => (
    <>
      <span className="font-num font-semibold">{row.segment}</span> {segmentName(row.segment)}
      {row.fromCore && (
        <span className="block text-[11px] text-[var(--muted)]">
          ↳ Chief complaint{row.radiates ? ' · radiates' : ''}
        </span>
      )}
      {(row.segment === 'CP' ||
        row.segment === 'CP1' ||
        row.segment === 'CP2' ||
        row.segment === 'CP3') &&
        !readOnly && (
          <span className="mt-1 flex gap-1" role="group" aria-label="Head segment">
            {(['CP', 'CP1', 'CP2', 'CP3'] as const).map((c) => (
              <ChipButton
                key={c}
                selected={row.segment === c}
                onClick={() => updateFm((cur) => setHeadSegment(cur, c))}
              >
                {c}
              </ChipButton>
            ))}
          </span>
        )}
    </>
  );
  const vrsInput = (row: FmSegmentRow) => (
    <ScoreInput
      label={`${row.segment} VRS`}
      title={row.vrsSuggested ? 'Suggested from the pain score — type to change' : undefined}
      disabled={readOnly}
      value={row.vrs}
      muted={row.vrsSuggested}
      onValue={(v) => updateFm((cur) => patchSegmentExtra(cur, row, { vrs: v }))}
    />
  );
  const painfulCell = (row: FmSegmentRow) => (
    <div className="flex flex-wrap items-center gap-1">
      {row.painful.map((m) => (
        <ChipButton
          key={m}
          selected
          disabled={readOnly}
          onClick={() =>
            updateFm((cur) =>
              patchSegmentExtra(cur, row, { painful: row.painful.filter((x) => x !== m) })
            )
          }
        >
          {m}
        </ChipButton>
      ))}
      {!readOnly &&
        painfulSuggestions(payload, row).map((m) => (
          <ChipButton
            key={m}
            selected={false}
            dashed
            onClick={() =>
              updateFm((cur) => patchSegmentExtra(cur, row, { painful: [...row.painful, m] }))
            }
          >
            + {m}
          </ChipButton>
        ))}
      {!readOnly && (
        <input
          type="text"
          aria-label={`${row.segment} other painful movement`}
          placeholder="+ other"
          value={typed[row.key] ?? ''}
          onChange={(e) => setTyped((t) => ({ ...t, [row.key]: e.target.value }))}
          onKeyDown={(e) => {
            const v = (typed[row.key] ?? '').trim();
            if (e.key === 'Enter' && v) {
              e.preventDefault();
              updateFm((cur) => patchSegmentExtra(cur, row, { painful: [...row.painful, v] }));
              setTyped((t) => ({ ...t, [row.key]: '' }));
            }
          }}
          className="w-24 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs"
        />
      )}
    </div>
  );
  const removeBtn = (row: FmSegmentRow) =>
    !readOnly && (
      <Button
        type="button"
        aria-label={`Remove ${row.segment}`}
        onClick={() => removeRow(row)}
        className="min-h-8 min-w-8 rounded-md px-2 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
      >
        ✕
      </Button>
    );
  /** Trauma and its onset in one quiet dropdown; it writes the complaint's onset (Core's Gradual / Flare-up / Sudden / Post-surgical). */
  const onsetCell = (row: FmSegmentRow) =>
    readOnly || !row.fromCore ? (
      traumaCell(row)
    ) : (
      <select
        aria-label={`${row.segment} trauma and onset`}
        value={row.onset ?? ''}
        onChange={(e) => e.target.value && onChange((prev) => setRowOnset(prev, row, e.target.value as NonNullable<ChiefComplaintV14['onset']>))}
        className={`h-8 rounded-md border bg-[var(--surface)] px-1.5 text-xs font-semibold focus:border-[var(--teal)] focus:outline-none ${row.trauma === 'Yes' ? 'border-[var(--amber)] text-[var(--amber-strong)]' : row.onset ? 'border-[var(--border)]' : 'border-dashed border-[var(--border)] text-[var(--muted)]'}`}
      >
        {!row.onset && <option value="">Onset…</option>}
        {ONSET_CHOICES.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    );
  /** Duration: the complaint's exact number and unit, typed here; one worked out from a date stays read-only. */
  const durationCell = (row: FmSegmentRow) => {
    if (readOnly || !row.fromCore || row.durationDerived) {
      return (
        <>
          {row.duration ?? '—'}
          {row.durationDerived && !readOnly && (
            <span className="block text-[11px] text-[var(--muted)]">from the injury / surgery date</span>
          )}
        </>
      );
    }
    const unit = row.durationExact?.unit ?? unitDraft[row.key] ?? 'weeks';
    return (
      <span className="inline-flex items-center gap-1">
        <input
          type="text"
          inputMode="numeric"
          aria-label={`${row.segment} duration`}
          placeholder={row.duration ?? 'e.g. 6'}
          value={row.durationExact?.n ?? ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
            const n = digits ? parseInt(digits, 10) : 0;
            onChange((prev) => setRowDuration(prev, row, n > 0 ? { n, unit } : null));
          }}
          className="font-num h-8 w-14 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-center text-xs tabular-nums placeholder:text-[var(--muted)]/70 focus:border-[var(--teal)] focus:outline-none"
        />
        <select
          aria-label={`${row.segment} duration unit`}
          value={unit}
          onChange={(e) => {
            const u = e.target.value as SinceUnit;
            setUnitDraft((d) => ({ ...d, [row.key]: u }));
            if (row.durationExact) onChange((prev) => setRowDuration(prev, row, { n: row.durationExact!.n, unit: u }));
          }}
          className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1 text-xs focus:border-[var(--teal)] focus:outline-none"
        >
          {DURATION_UNITS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </span>
    );
  };
  const traumaText = (row: FmSegmentRow) =>
    row.trauma ? (row.trauma === 'Yes' ? 'Yes' : 'No') : '—';
  const traumaCell = (row: FmSegmentRow) =>
    row.trauma === 'Yes' ? (
      <span className="rounded-full bg-[var(--amber-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--amber-strong)]">
        Yes
      </span>
    ) : (
      <span className="text-[var(--muted)]">{traumaText(row)}</span>
    );
  /**
   * Side comes from the Chief complaint (or the concurrent complaint) and is shown as a quiet dropdown: change it here
   * and it is written back to where Core keeps it. Midline segments have none. A missing side reads "Side…".
   */
  const sidePill = (row: FmSegmentRow) =>
    isMidlineSegment(row.segment) ? (
      <span className="text-[var(--muted)]">—</span>
    ) : (
      <select
        aria-label={`${row.segment} side`}
        disabled={readOnly}
        value={row.side ?? ''}
        onChange={(e) => e.target.value && onChange((prev) => unconfirmCarried(setRowSide(prev, row, e.target.value as 'Left' | 'Right' | 'Bilateral')))}
        className={`h-8 rounded-md border bg-[var(--surface)] px-1.5 text-xs font-semibold focus:border-[var(--teal)] focus:outline-none disabled:opacity-60 ${row.side ? 'border-[var(--border)]' : 'border-dashed border-[var(--amber)] text-[var(--amber-strong)]'}`}
      >
        {!row.side && <option value="">Side…</option>}
        <option value="Left">Left</option>
        <option value="Right">Right</option>
        <option value="Bilateral">Both</option>
      </select>
    );

  const groups: FmRole[] = ['SiPa', 'PaConc', 'Int'];
  const visibleGroups = groups.filter((r) => r !== 'Int' || rows.some((x) => x.role === 'Int'));

  return (
    <section
      data-testid="fm-card-segments"
      id="fm-card-segments"
      className="space-y-3 scroll-mt-28"
    >
      <FmCardHeader
        number={1}
        title="Segments"
        hint="Rows marked ↳ are read from the Chief complaint; adding or removing one changes the complaint"
      />

      {isPhone ? (
        // Phone: one block per segment (owner, 2026-12-03: keep the content, improve the layout for phones).
        <div className="space-y-2">
          {visibleGroups.map((role) => {
            const groupRows = rows.filter((r) => r.role === role);
            return (
              <div key={role} className="space-y-1.5">
                <div
                  data-testid={`fm-group-${role}`}
                  className="rounded-md bg-[var(--paper)] px-2.5 py-0.5"
                >
                  {groupHead(role)}
                </div>
                {groupRows.map((row) => (
                  <div
                    key={row.key}
                    data-testid="fm-seg-row"
                    className="space-y-2 rounded-lg border border-[var(--border)] p-2.5 text-[13px]"
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">{segCell(row)}</div>
                      {sidePill(row)}
                      {removeBtn(row)}
                    </div>
                    <dl className="grid grid-cols-4 gap-2">
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Duration
                        </dt>
                        <dd className="m-0">{durationCell(row)}</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Trauma
                        </dt>
                        <dd className="m-0">{onsetCell(row)}</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Rec/Con
                        </dt>
                        <dd className="m-0">{row.recCon ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          VRS
                        </dt>
                        <dd className="m-0">{vrsInput(row)}</dd>
                      </div>
                    </dl>
                    <div>
                      <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        Painful movements
                      </div>
                      {painfulCell(row)}
                    </div>
                  </div>
                ))}
                {groupRows.length === 0 && role !== 'Int' && (
                  <p className="px-2.5 text-xs text-[var(--muted)]">{emptyText(role)}</p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              {/* Column tints (owner, 2026-12-03): the complaint's facts grey, FM's own entries teal; no band-title row. */}
              <tr className="text-left text-[11px] uppercase tracking-wide">
                <th className="whitespace-nowrap border-b border-[var(--border)] bg-[var(--paper)] px-2.5 py-1 font-semibold text-[var(--muted)]">
                  Segment
                </th>
                {(['Side', 'Duration', 'Trauma', 'Rec/Con'] as const).map((h, i) => (
                  <th
                    key={h}
                    className={`${CORE_COL} whitespace-nowrap border-b border-[var(--border)] px-2.5 py-1 font-semibold text-[var(--muted)] ${i === 0 ? 'border-l-2 border-l-[var(--border)]' : ''}`}
                  >
                    {h}
                  </th>
                ))}
                {(['VRS', 'Painful movements'] as const).map((h, i) => (
                  <th
                    key={h}
                    className={`${FM_COL} whitespace-nowrap border-b border-[var(--border)] px-2.5 py-1 font-semibold ${i === 0 ? 'border-l-2 border-l-[var(--border)]' : ''}`}
                  >
                    {h}
                  </th>
                ))}
                <th
                  className="border-b border-[var(--border)] bg-[var(--paper)]"
                  aria-hidden="true"
                />
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map((role) => {
                const groupRows = rows.filter((r) => r.role === role);
                return [
                  <tr
                    key={`h-${role}`}
                    data-testid={`fm-group-${role}`}
                    className="bg-[var(--paper)]"
                  >
                    <td colSpan={8} className="px-2.5 py-0.5">
                      {groupHead(role)}
                    </td>
                  </tr>,
                  ...groupRows.map((row) => (
                    <tr
                      key={row.key}
                      data-testid="fm-seg-row"
                      className="border-b border-[var(--border)]/60 align-top last:border-b-0"
                    >
                      <td className="whitespace-nowrap px-2.5 py-2">{segCell(row)}</td>
                      <td
                        className={`${CORE_CELL} border-l-2 border-l-[var(--border)] px-2.5 py-2`}
                      >
                        {sidePill(row)}
                      </td>
                      <td className={`${CORE_CELL} whitespace-nowrap px-2.5 py-2`}>
                        {durationCell(row)}
                      </td>
                      <td className={`${CORE_CELL} whitespace-nowrap px-2.5 py-2`}>
                        {onsetCell(row)}
                      </td>
                      <td className={`${CORE_CELL} whitespace-nowrap px-2.5 py-2`}>
                        {row.recCon ?? '—'}
                      </td>
                      <td className="border-l-2 border-l-[var(--border)] px-2.5 py-2">
                        {vrsInput(row)}
                      </td>
                      <td className="px-2.5 py-2">{painfulCell(row)}</td>
                      <td className="px-1 py-2">{removeBtn(row)}</td>
                    </tr>
                  )),
                  ...(groupRows.length === 0 && role !== 'Int'
                    ? [
                        <tr key={`e-${role}`}>
                          <td colSpan={8} className="px-2.5 py-2 text-xs text-[var(--muted)]">
                            {emptyText(role)}
                          </td>
                        </tr>,
                      ]
                    : []),
                ];
              })}
            </tbody>
          </table>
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
