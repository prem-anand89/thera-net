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
import type { AssessmentPayloadV14, ComplaintAreaKey } from '@/domain/assessment/payload';
import {
  addConcurrentArea,
  addPrimaryArea,
  fmSegmentRows,
  painfulSuggestions,
  patchSegmentExtra,
  removeSegmentFromComplaint,
  segmentAreaOptions,
  segmentsOfGroup,
  setHeadSegment,
  unconfirmCarried,
  type FmRole,
  type FmSegmentRow,
} from '@/domain/fm/fmBridge';
import { readFm, withFm, type FmModuleV1, type FmSegment } from '@/domain/fm/fmPayload';
import { sideLetter } from '@/domain/fm/fmPatterns';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';

const GROUP_LABEL = 'Segment';
const segmentName = (s: FmSegment): string =>
  SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;

const ROLE_LABEL: Readonly<Record<FmRole, string>> = {
  SiPa: 'Primary',
  PaConc: 'Concurrent',
  Int: 'Internal',
};
const ADD_TITLE: Readonly<Record<'SiPa' | 'PaConc', string>> = {
  SiPa: 'Primary · SiPa: neighbouring segments only',
  PaConc: 'Concurrent · PaConc: creates a secondary complaint',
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

  const addButtons = !readOnly && (
    <div data-testid="fm-seg-add" className="flex flex-wrap items-center gap-2">
      {(['SiPa', 'PaConc'] as const).map((role) => (
        <Button
          key={role}
          type="button"
          title={ADD_TITLE[role]}
          onClick={() => {
            setAdding(role);
            setChosenSegment(null);
            setBlocked(null);
          }}
          className="min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
        >
          + {role === 'SiPa' ? 'Primary' : 'Concurrent'} segment
        </Button>
      ))}
    </div>
  );
  /** Under the segment name: where the row comes from, then its duration and trauma (one small line). */
  const originLine = (row: FmSegmentRow) => (
    <span className="block text-[11px] text-[var(--muted)]">
      {ROLE_LABEL[row.role]} · {row.fromCore ? 'from Chief complaint' : 'FM only'}
      {row.radiates ? ' · radiates' : ''}
      {row.duration ? ` · ${row.duration}` : ''}
      {row.trauma === 'Yes' && (
        <span className="ml-1 rounded-full bg-[var(--amber-light)] px-1.5 font-semibold text-[var(--amber-strong)]">
          trauma
        </span>
      )}
    </span>
  );
  const segCell = (row: FmSegmentRow) => (
    <>
      <span className="font-num font-semibold">{row.segment}</span> {segmentName(row.segment)}
      {originLine(row)}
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
    <input
      type="number"
      min={0}
      max={10}
      inputMode="numeric"
      aria-label={`${row.segment} VRS`}
      title={row.vrsSuggested ? 'Suggested from the pain score — type to change' : undefined}
      disabled={readOnly}
      value={row.vrs ?? ''}
      onChange={(e) =>
        updateFm((cur) =>
          patchSegmentExtra(cur, row, {
            vrs: e.target.value === '' ? null : Number(e.target.value),
          })
        )
      }
      className={`font-num h-9 w-14 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-[15px] font-semibold tabular-nums focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:opacity-60 ${row.vrsSuggested ? 'italic font-normal text-[var(--muted)]' : ''}`}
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
  const sidePill = (row: FmSegmentRow) => (
    <span className="inline-grid h-6 min-w-7 place-items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-xs font-bold">
      {sideLetter(row.side) || '—'}
    </span>
  );

  return (
    <section
      data-testid="fm-card-segments"
      id="fm-card-segments"
      className="space-y-3 scroll-mt-28"
    >
      <FmCardHeader
        number={1}
        title="Segments"
        hint="Read from the Chief complaint; adding or removing one changes the complaint"
      />

      {rows.length === 0 && (
        <p className="text-xs text-[var(--muted)]">
          No segments yet — add one, or record the Chief complaint.
        </p>
      )}

      {rows.length > 0 && isPhone && (
        // Phone: one block per segment.
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.key}
              data-testid="fm-seg-row"
              className="space-y-2 rounded-lg border border-[var(--border)] p-2.5 text-[13px]"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">{segCell(row)}</div>
                <span className="pt-0.5 text-xs font-semibold text-[var(--muted)]">
                  {sideLetter(row.side) || '—'}
                </span>
                {removeBtn(row)}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  VRS
                </span>
                {vrsInput(row)}
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Painful movements
                </div>
                {painfulCell(row)}
              </div>
            </div>
          ))}
        </div>
      )}

      {rows.length > 0 && !isPhone && (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                <th className="px-2.5 py-1.5 font-semibold">Segment</th>
                <th className="px-2.5 py-1.5 font-semibold">Side</th>
                <th className="px-2.5 py-1.5 font-semibold">VRS</th>
                <th className="px-2.5 py-1.5 font-semibold">Painful movements</th>
                <th className="px-1 py-1.5" aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  data-testid="fm-seg-row"
                  className="border-b border-[var(--border)]/60 align-top last:border-b-0"
                >
                  <td className="whitespace-nowrap px-2.5 py-2">{segCell(row)}</td>
                  <td className="px-2.5 py-2">{sidePill(row)}</td>
                  <td className="px-2.5 py-2">{vrsInput(row)}</td>
                  <td className="px-2.5 py-2">{painfulCell(row)}</td>
                  <td className="px-1 py-2">{removeBtn(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {addButtons}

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
