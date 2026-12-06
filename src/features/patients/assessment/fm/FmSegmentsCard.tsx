/**
 * FM Card 1 — Segments (FM plan rev 3.1, §4.1; redesigned 2026-12-03). One row per complaint: its segment codes on one
 * line, then its facts once — side, since, trauma, Rec/Con, pain and painful movements — all READ from the Chief
 * complaint (or the concurrent complaint) and written back to it. Adding or removing a segment changes the complaint
 * through the area-picker rules, with Undo. Only Int rows are FM's own.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import { clinicToday } from '@/domain/clinicRegion';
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
} from '@/domain/assessment/payload';
import {
  addConcurrentArea,
  addPrimaryArea,
  fmComplaintGroups,
  painfulSuggestionGroups,
  setGroupPain,
  setGroupPainMax,
  setGroupPainful,
  setGroupRecCon,
  setGroupSeverity,
  removeSegmentFromComplaint,
  segmentAreaOptions,
  segmentsOfGroup,
  setHeadSegment,
  setRowDuration,
  setRowFirstEpisode,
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
import { SinceCell } from './SinceCell';

const GROUP_LABEL = 'Segment';
const segmentName = (s: FmSegment): string =>
  SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;

/** Onset as Core stores it; the Yes / No in front is what the Trauma column has always meant. */
const ONSET_CHOICES: readonly {
  key: 'Insidious' | 'Flare-up' | 'Sudden' | 'Sudden:Medical' | 'Post-Surgical';
  label: string;
}[] = [
  { key: 'Insidious', label: 'No · gradual' },
  { key: 'Flare-up', label: 'No · flare-up' },
  { key: 'Sudden:Medical', label: 'No · medical' },
  { key: 'Sudden', label: 'Yes · sudden injury' },
  { key: 'Post-Surgical', label: 'Yes · post-surgical' },
];
const onsetChoiceKey = (row: FmSegmentRow) =>
  row.onset === 'Sudden' && row.suddenCause === 'Medical' ? 'Sudden:Medical' : (row.onset ?? '');
const ROLE_HEAD: Readonly<Record<FmRole, { title: string; code: string; stripe: string }>> = {
  SiPa: { title: 'Primary complaint', code: 'SiPa', stripe: 'border-l-[var(--teal)]' },
  PaConc: { title: 'Concurrent complaint', code: 'PaConc', stripe: 'border-l-[var(--amber)]' },
  Int: { title: 'Internal', code: 'Int', stripe: 'border-l-[var(--muted)]' },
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
  'VRS (n-M)',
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
  const [adding, setAdding] = useState<'SiPa' | 'PaConc' | 'Int' | null>(null);
  const [group, setGroup] = useState<ComplaintAreaGroup>('ll');
  const [chosenSegment, setChosenSegment] = useState<FmSegment | null>(null);
  const [blocked, setBlocked] = useState<{ area: ComplaintAreaKey; why: 'cap' | 'chain' } | null>(
    null
  );
  const [note, setNote] = useState('');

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
    if (adding === 'Int') {
      const existing = fm?.segments ?? [];
      if (existing.some((e) => e.segment === segment && e.role === 'Int')) {
        setNote(`${segment} is already listed under Internal.`);
        closePicker();
        return;
      }
      const before = fm;
      updateFm((cur) => ({
        ...(cur ?? { version: '1.0' as const }),
        segments: [...(cur?.segments ?? []), { segment, role: 'Int' }],
      }));
      notifyRemove(
        `${segment} (internal)`,
        () => onChange((prev) => withFm(prev, restoreFmKeys(readFm(prev), before, ['segments']))),
        'Added'
      );
      closePicker();
      return;
    }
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

  const openPicker = (role: 'SiPa' | 'PaConc' | 'Int') => {
    setAdding((cur) => (cur === role ? null : role));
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
                className="inline-flex min-h-7 min-w-6 items-center justify-center rounded text-hint text-[var(--muted)]/75 hover:bg-[var(--paper)] hover:text-[var(--rust)]"
              >
                ✕
              </Button>
            )}
          </span>
        ))}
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
    const choiceKey = onsetChoiceKey(row);
    if (readOnly || !row.fromCore)
      return row.trauma === 'Yes' ? (
        <span className="font-semibold text-[var(--amber-strong)]">
          {ONSET_CHOICES.find((o) => o.key === choiceKey)?.label ?? 'Yes'}
        </span>
      ) : (
        <span className={row.onset ? '' : 'text-[var(--muted)]'}>
          {ONSET_CHOICES.find((o) => o.key === choiceKey)?.label ?? row.trauma ?? '—'}
        </span>
      );
    return (
      <select
        aria-label={`${row.segment} trauma and onset`}
        value={choiceKey}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          if (v === 'Sudden:Medical') {
            onChange((prev) => setRowOnset(prev, row, 'Sudden', 'Medical'));
          } else {
            onChange((prev) =>
              setRowOnset(prev, row, v as NonNullable<ChiefComplaintV14['onset']>)
            );
          }
        }}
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
  /** Since: sentence readout that opens a portalled popover for Since and First started. */
  const durationCell = (g: FmComplaintGroup) => {
    const row = g.main;
    if (!row.fromCore) return <span className="text-[var(--muted)]">—</span>;
    const hideFirst = g.role === 'SiPa' && row.episodePattern === 'First';
    return (
      <SinceCell
        segment={row.segment}
        durationExact={row.durationExact}
        sinceBand={row.sinceBand}
        durationDerived={row.durationDerived}
        derivedText={row.duration}
        firstEpisode={row.firstEpisode}
        firstEpisodeAsOf={row.firstEpisodeAsOf}
        hideFirst={hideFirst}
        readOnly={readOnly}
        onDurationChange={(d) => onChange((prev) => unconfirmCarried(setRowDuration(prev, row, d)))}
        onFirstEpisodeChange={(d) =>
          onChange((prev) => unconfirmCarried(setRowFirstEpisode(prev, row, d, clinicToday({}))))
        }
      />
    );
  };
  /** Pain now / max: primary shows two ScoreInputs; concurrent shows severity; Int keeps its own VRS. */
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
    ) : g.role === 'SiPa' ? (
      <div className="inline-flex items-center gap-1">
        <ScoreInput
          label={`${g.main.segment} pain now`}
          bare
          disabled={readOnly}
          value={g.pain}
          onValue={(v) => onChange((prev) => unconfirmCarried(setGroupPain(prev, g, v)))}
        />
        <span className="text-xs text-[var(--muted)]" aria-hidden="true">
          –
        </span>
        <ScoreInput
          label={`${g.main.segment} pain max`}
          bare
          disabled={readOnly}
          value={g.painMax}
          onValue={(v) => onChange((prev) => unconfirmCarried(setGroupPainMax(prev, g, v)))}
        />
      </div>
    ) : (
      <ScoreInput
        label={`${g.main.segment} pain`}
        bare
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
  const recConCell = (g: FmComplaintGroup) =>
    !g.main.fromCore ? (
      <span className="text-[var(--muted)]">—</span>
    ) : (
      <select
        aria-label={`${g.main.segment} Rec/Con`}
        disabled={readOnly}
        value={g.main.recCon ?? ''}
        onChange={(e) =>
          onChange((prev) =>
            unconfirmCarried(
              setGroupRecCon(prev, g, (e.target.value || null) as 'Rec' | 'Con' | null)
            )
          )
        }
        className={ghost(Boolean(g.main.recCon))}
      >
        <option value="">Not set</option>
        <option value="Rec">Rec</option>
        <option value="Con">Con</option>
      </select>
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
  const groupHead = (role: FmRole) => (
    <div className="flex flex-wrap items-center gap-2 px-3 pb-1 pt-2.5">
      <span className="text-sm font-semibold text-[var(--ink)]">{ROLE_HEAD[role].title}</span>
      <span className="font-mono rounded bg-[var(--paper)] px-1.5 text-xs text-[var(--muted)]">
        {ROLE_HEAD[role].code}
      </span>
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
      className="space-y-3 scroll-mt-[var(--fm-anchor-mt,11rem)]"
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
          {groupHead('SiPa')}
          <p className="px-3 pb-3 text-label text-[var(--muted)]">{emptyPrimary}</p>
        </section>
      )}

      {ordered.map((g) => (
        <section
          key={g.key}
          data-testid={`fm-group-${g.role}`}
          aria-label={ROLE_HEAD[g.role].title}
          className={boxCls(g.role)}
        >
          {groupHead(g.role)}
          {isPhone ? (
            // Phone: the same facts stacked, two to a line (owner, 2026-12-03).
            <div className="space-y-3 px-3 pb-3">
              {codesCell(g)}
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                {HEADS.slice(1, 6).map((h, k) => {
                  const label = h === 'VRS (n-M)' && g.role === 'PaConc' ? 'Severity' : h;
                  return (
                    <div key={h} className="min-w-0">
                      <dt
                        className={`text-hint font-semibold tracking-wide text-[var(--muted)] ${label === 'VRS (n-M)' ? 'normal-case' : 'uppercase'}`}
                      >
                        {label}
                      </dt>
                      <dd className="m-0 text-sm">{cells(g)[k + 1]}</dd>
                    </div>
                  );
                })}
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
                  <col className="w-[88px]" />
                  <col className="w-[158px]" />
                  <col className="w-[152px]" />
                  <col className="w-[104px]" />
                  <col className="w-[144px]" />
                  <col />
                </colgroup>
                <thead>
                  <tr className="text-left text-hint tracking-wide">
                    {HEADS.map((h) => {
                      const label = h === 'VRS (n-M)' && g.role === 'PaConc' ? 'Severity' : h;
                      return (
                        <th
                          key={h}
                          scope="col"
                          className={`border-b border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--muted)] ${label === 'VRS (n-M)' ? 'normal-case' : 'uppercase'}`}
                        >
                          {label}
                        </th>
                      );
                    })}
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
            aria-expanded={adding === 'SiPa'}
            onClick={() => openPicker('SiPa')}
            className={`min-h-8 rounded-full border px-3 text-xs font-semibold ${adding === 'SiPa'
                ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                : 'border-dashed border-[var(--teal)] text-[var(--teal)] hover:bg-[var(--teal-light)]'
              }`}
          >
            + Primary segment
          </Button>
          <Button
            type="button"
            aria-expanded={adding === 'PaConc'}
            onClick={() => openPicker('PaConc')}
            className={`min-h-8 rounded-full border px-3 text-xs font-semibold ${adding === 'PaConc'
                ? 'border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)]'
                : 'border-dashed border-[var(--amber)] text-[var(--amber-strong)] hover:bg-[var(--amber-light)]'
              }`}
          >
            + Concurrent complaint
          </Button>
          <Button
            type="button"
            aria-expanded={adding === 'Int'}
            onClick={() => openPicker('Int')}
            className={`min-h-8 rounded-full border px-3 text-xs font-semibold ${adding === 'Int'
                ? 'border-[var(--muted)] bg-[var(--paper)] text-[var(--ink)]'
                : 'border-dashed border-[var(--border)] text-[var(--muted)] hover:border-[var(--muted)] hover:text-[var(--ink)]'
              }`}
          >
            + Int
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
              Add to {adding === 'SiPa' ? 'primary' : adding === 'PaConc' ? 'concurrent' : 'internal'}:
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
