import { useState } from 'react';
import { formatDateDMY } from '@/domain/fiscalYear';
import { Button } from '@/components/Button';
import { pillAccent, pillSmDanger } from '@/components/ui';
import { carryOutcomes, type OutcomeEntryV14 } from '@/domain/assessment/outcomes';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, RegionKey } from '@/domain/assessment/payload';
import type { PinnedMeasure } from '@/domain/assessment/pins';
import type { SessionMeasureEntry } from '@/domain/sessionNote';
import { summariseReading } from '@/domain/sports/derive';
import { latestReading, type EpisodeNote } from '@/domain/sports/episode';
import { measureDef } from '@/domain/sports/measures';
import {
  dynamometerUnit, hasSides, isLsiMeasure, isPerLegTest, isSessionTest, lsiBand, pinMeasureId, sessionEntryLsi,
} from '@/domain/sports/sessionMeasures';
import { searchLibrary, testName } from '@/domain/sports/testLibrary';
import type { Side } from '@/domain/sports/types';
import type { MeasureKind, MeasureSide } from '@/domain/sessionMeasureNames';
import { SessionMeasurePicker } from './SessionMeasurePicker';
import { revealChipCls } from './assessment/AssessmentControls';
import { AssessmentUndoProvider } from './assessment/AssessmentRefinements';
import { OutcomeMeasuresBlock } from './assessment/OutcomeMeasuresBlock';

function parseFirstNumber(val: string | undefined): number | null {
  if (!val) return null;
  const m = /-?\d+(\.\d+)?/.exec(val);
  return m ? Number(m[0]) : null;
}

function formatDelta(current: string, last: string, unit?: string): string | null {
  const c = parseFirstNumber(current);
  const l = parseFirstNumber(last);
  if (c === null || l === null) return null;
  const diff = Math.round((c - l) * 10) / 10;
  if (diff === 0) return 'Same';
  const sign = diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`;
  return `${sign}${unit ?? ''}`;
}

/**
 * A repeated value stays repeated, with the day it was measured, until its value actually changes ("Painful" and an
 * after-treatment value do not change it).
 */
function carriedAfter(existing: SessionMeasureEntry | undefined, patch: Partial<SessionMeasureEntry>): Pick<SessionMeasureEntry, 'carried' | 'measuredOn'> {
  const changed =
    (patch.value !== undefined && patch.value !== existing?.value) ||
    (patch.right !== undefined && patch.right !== existing?.right) ||
    (patch.left !== undefined && patch.left !== existing?.left);
  if (changed) return { carried: false, measuredOn: undefined };
  return { carried: Boolean(existing?.carried), ...(existing?.measuredOn ? { measuredOn: existing.measuredOn } : {}) };
}

/** "Same today": the figure is today's own result now. */
const testedToday = (patch: Partial<SessionMeasureEntry>) => (patch.carried === false ? { carried: false, measuredOn: undefined } : {});

const isRepeated = (e: SessionMeasureEntry | undefined): boolean => Boolean(e && (e.carried || e.measuredOn));

/** "From 12/12/26": this figure is an earlier one. "Same today" is for when it was tested again and came out the same. */
function RepeatedTag({ entry, readOnly, onTested }: { entry: SessionMeasureEntry; readOnly: boolean; onTested: () => void }) {
  return (
    <>
      <span className="rounded bg-[var(--teal-light)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--teal-strong)]">
        {entry.measuredOn ? `From ${formatDateDMY(entry.measuredOn)}` : 'Carried'}
      </span>
      {!readOnly && (
        <Button type="button" aria-label={`${entry.name}: tested today, same result`} className={revealChipCls} onClick={onTested}>
          Same today
        </Button>
      )}
    </>
  );
}

/** Sports tests in the session card (beta): present only when the patient has a pathway, or a sport pack with sports switched on. */
export interface SessionSportsContext {
  /** The involved leg, when the pathway or the complaint names it. */
  involved: Side | null;
  /** Completed notes of this episode that came before this note, oldest first ("last" readings). */
  episode: readonly EpisodeNote[];
  /** This note's clinical date (YYYY-MM-DD). */
  date: string;
}

const LSI_DOT: Record<'red' | 'amber' | 'green', string> = {
  red: 'bg-[var(--rust)]',
  amber: 'bg-amber-500',
  green: 'bg-[var(--teal)]',
};

function sideValue(e: Pick<SessionMeasureEntry, 'right' | 'left'>, involved: Side | null): string {
  return involved === 'R' ? (e.right ?? '') : involved === 'L' ? (e.left ?? '') : '';
}

/** Right and left inputs for a per-leg test, the live LSI and the last reading. Text carries every meaning (the dot is extra). */
function SidedFields({
  name, entry, involved, unit, sports, measureId, readOnly, onChange,
}: {
  name: string;
  entry: SessionMeasureEntry | undefined;
  involved: Side | null;
  unit: string;
  sports: SessionSportsContext;
  measureId: string;
  readOnly: boolean;
  onChange: (patch: { right?: string; left?: string }) => void;
}) {
  // LSI only for measures scored by LSI; others would show a meaningless percentage.
  const lsiMeasure = isLsiMeasure(measureId);
  const lsi = lsiMeasure && entry && involved ? sessionEntryLsi(entry, involved, sports.date) : null;
  const last = latestReading(sports.episode, measureId);
  const lastSummary = lsiMeasure && last && involved ? summariseReading(last, involved, null) : null;
  const sideInput = (side: Side) => {
    const isInv = involved === side;
    const text = side === 'R' ? 'Right' : 'Left';
    return (
      <label className="flex items-center gap-1 text-xs text-[var(--muted)]">
        <span className="font-semibold text-[var(--ink)]">{side}</span>
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${name} ${text.toLowerCase()}${isInv ? ' (involved)' : ''}`}
          disabled={readOnly}
          value={(side === 'R' ? entry?.right : entry?.left) ?? ''}
          placeholder={unit}
          onChange={(e) => onChange(side === 'R' ? { right: e.target.value } : { left: e.target.value })}
          className={`font-num min-h-8 w-20 rounded-lg border bg-[var(--surface)] px-2 text-center text-sm font-semibold text-[var(--ink)] ${
            isInv ? 'border-[var(--teal)]' : 'border-[var(--border)]'
          }`}
        />
        {isInv && <span className="text-[10px] font-semibold uppercase text-[var(--teal-strong)]">involved</span>}
      </label>
    );
  };
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {involved === 'L' ? <>{sideInput('L')}{sideInput('R')}</> : <>{sideInput('R')}{sideInput('L')}</>}
        {unit && <span className="text-xs text-[var(--muted)]">{unit}</span>}
        {lsi !== null && (
          <span className="font-num inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
            <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 rounded-full ${LSI_DOT[lsiBand(Math.round(lsi))]}`} />
            LSI {Math.round(lsi)}%
          </span>
        )}
      </div>
      {last && (
        <div className="text-xs text-[var(--muted)]">
          Last:{' '}
          <strong className="font-num text-[var(--ink)]">
            {[
              last.right ? `R ${last.right.value}` : '',
              last.left ? `L ${last.left.value}` : '',
              lastSummary?.lsi.lsi != null ? `${Math.round(lastSummary.lsi.lsi)}%` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </strong>
        </div>
      )}
    </div>
  );
}

function inferUnit(pin: PinnedMeasure): string {
  if (pin.kind === 'rom') return pin.value.includes('cm') ? ' cm' : '°';
  if (pin.kind === 'mmt') {
    const u = dynamometerUnit(pin.value);
    return u ? ` ${u}` : '/5';
  }
  return '';
}

/** A right / left entry shown without the sports tools (switch off): read-only, so it cannot drift from `value`. */
function SidedReadOnly({ entry }: { entry: SessionMeasureEntry }) {
  const u = entry.unit?.trim() ?? '';
  const fig = (f: string) => (u && !f.toLowerCase().endsWith(u.toLowerCase()) ? `${f} ${u}` : f);
  return (
    <div className="font-num text-sm font-semibold text-[var(--ink)]" data-testid="sided-readonly">
      {[entry.right?.trim() ? `R ${fig(entry.right.trim())}` : '', entry.left?.trim() ? `L ${fig(entry.left.trim())}` : '']
        .filter(Boolean)
        .join(' · ')}
    </div>
  );
}

const FUNC_CHIPS = ['Poor', 'Fair', 'Good'] as const;
const MMT_CHIPS = ['0', '1', '2', '3', '4', '5'] as const;
const QUICK_MEASURE_PILLS: readonly { kind: MeasureKind; name: string }[] = [
  { kind: 'rom', name: 'ROM' },
  { kind: 'strength', name: 'Strength / MMT' },
  { kind: 'functional', name: 'Functional test' },
  { kind: 'balance', name: 'Balance' },
  { kind: 'tone', name: 'Tone (MAS)' },
  { kind: 'special', name: 'Special test' },
];

/** A row added before the picker existed is named only by its kind ("ROM"): the kind it still has to be named within. */
const vagueKind = (name: string): MeasureKind | null => QUICK_MEASURE_PILLS.find((q) => q.name === name)?.kind ?? null;

function valuePlaceholder(m: SessionMeasureEntry): string {
  if (m.unit === '°') return 'e.g. 115°';
  if (m.unit === '/5') return 'e.g. 4/5 or 190 N';
  if (m.unit) return m.unit;
  return m.name.startsWith('Tone (MAS)') ? 'e.g. 1+' : 'Result';
}

export function SessionMeasuresCard({
  pins,
  previousMeasures,
  previousDate,
  assessmentDate,
  measures,
  objectiveText,
  outcomes,
  baselineOutcomes,
  assessmentRegion,
  assessmentSide = null,
  isProgressReview,
  readOnly,
  sports,
  onChangeMeasures,
  onChangeObjective,
  onChangeOutcomes,
}: {
  pins: readonly PinnedMeasure[];
  previousMeasures?: readonly SessionMeasureEntry[];
  /** Clinical dates of the note `previousMeasures` comes from and of the assessment the pins come from. */
  previousDate?: string;
  assessmentDate?: string;
  measures: readonly SessionMeasureEntry[];
  objectiveText: string;
  outcomes: readonly OutcomeEntryV14[];
  /** The assessment's recorded outcome scales; a progress review offers to re-score the ones not yet entered today. */
  baselineOutcomes?: readonly OutcomeEntryV14[];
  assessmentRegion: RegionKey | '';
  /** The complaint's side, preselected when a measure is added. */
  assessmentSide?: MeasureSide | null;
  isProgressReview: boolean;
  readOnly: boolean;
  /** Beta sports tests (R / L entry, + Add test). Omit, or pass only when the switch is on and a pathway or sport pack exists. */
  sports?: SessionSportsContext;
  onChangeMeasures: (next: SessionMeasureEntry[]) => void;
  onChangeObjective: (next: string) => void;
  onChangeOutcomes: (next: OutcomeEntryV14[]) => void;
}) {
  const [expanded, setExpanded] = useState(
    () => isProgressReview || measures.length > 0 || objectiveText.trim().length > 0
  );
  const [showExamNote, setShowExamNote] = useState(() => objectiveText.trim().length > 0);
  const [picker, setPicker] = useState<MeasureKind | null>(null);
  /** The plain row ("ROM") being given its region, side and movement. */
  const [namingRow, setNamingRow] = useState<string | null>(null);
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customMeasureName, setCustomMeasureName] = useState('');
  const [recheckOpen, setRecheckOpen] = useState<Set<string>>(() => {
    const s = new Set<string>();
    for (const m of measures) if (m.afterValue) s.add(m.findingId ?? m.name);
    return s;
  });

  const sportsOn = !!sports;
  const [chosenSide, setChosenSide] = useState<Side | null>(null);
  const [showAddTest, setShowAddTest] = useState(false);
  const [testQuery, setTestQuery] = useState('');
  const involved: Side | null = sports?.involved ?? chosenSide;

  const prevByPin = new Map((previousMeasures ?? []).map((m) => [m.findingId ?? m.name, m]));
  const entryByPin = new Map(measures.map((m) => [m.findingId ?? m.name, m]));
  const pinIds = new Set(pins.map((p) => p.id));
  const adHocMeasures = measures.filter((m) => !m.findingId || !pinIds.has(m.findingId));
  /** A library test already on this note (added, or standing in for a pinned knee strength finding). */
  const hasTest = (measureId: string) =>
    measures.some((m) => m.measureId === measureId) || pins.some((p) => pinMeasureId(p) === measureId);
  const isOpen = isProgressReview || expanded;
  const isKneeCase = /knee/i.test(assessmentRegion);

  function upsertMeasure(pin: PinnedMeasure, patch: Partial<SessionMeasureEntry>) {
    const unit = inferUnit(pin);
    const key = pin.id;
    const existing = entryByPin.get(key);
    const updated: SessionMeasureEntry = {
      findingId: pin.id,
      name: pin.name,
      unit: unit.trim() || undefined,
      value: existing?.value ?? '',
      ...existing,
      ...patch,
      ...carriedAfter(existing, patch),
      ...testedToday(patch),
    };
    const next = measures.filter((m) => (m.findingId ?? m.name) !== key);
    // Blank rows are not stored unless painful/afterValue is present
    if (updated.value.trim() || updated.afterValue?.trim() || updated.painful || hasSides(updated)) {
      next.push(updated);
    }
    onChangeMeasures(next);
  }

  /** Typing a leg's figure: `value` follows the involved leg so older display, print and summaries keep working. */
  function withSides(existing: SessionMeasureEntry | undefined, patch: { right?: string; left?: string }) {
    const merged = { right: existing?.right, left: existing?.left, ...patch };
    return { ...patch, value: sideValue(merged, involved), ...(involved ? { involved } : {}) };
  }

  function updateSidedPin(pin: PinnedMeasure, measureId: string, patch: { right?: string; left?: string }) {
    const existing = entryByPin.get(pin.id);
    upsertMeasure(pin, { measureId, unit: inferUnit(pin).trim() || undefined, ...withSides(existing, patch) });
  }

  function chooseInvolved(side: Side) {
    setChosenSide(side);
    onChangeMeasures(
      measures.map((m) => (m.measureId && isPerLegTest(m.measureId) && hasSides(m) ? { ...m, involved: side, value: sideValue(m, side) } : m))
    );
  }

  function addTest(measureId: string) {
    const def = measureDef(measureId);
    if (!def) return;
    setExpanded(true);
    addAdHocMeasure(testName(measureId), def.unit, measureId);
    setShowAddTest(false);
    setTestQuery('');
  }

  function lastDisplayFor(pin: PinnedMeasure): string {
    return prevByPin.get(pin.id)?.value || pin.value || '—';
  }

  function stepRom(pin: PinnedMeasure, delta: number, isAfter = false) {
    const entry = entryByPin.get(pin.id);
    const unit = inferUnit(pin);
    const last = parseFirstNumber(lastDisplayFor(pin)) ?? 0;
    const currentStr = isAfter ? entry?.afterValue : entry?.value;
    const current = parseFirstNumber(currentStr);
    // The pin's own unit (degrees or cm); a centimetre measure steps by 1, not 5.
    const step = unit.trim() === 'cm' ? Math.sign(delta) : delta;
    const nextVal = Math.round(((current ?? last) + step) * 10) / 10;
    const formatted = `${nextVal}${unit}`;
    if (isAfter) {
      upsertMeasure(pin, { afterValue: formatted });
    } else {
      upsertMeasure(pin, { value: formatted });
    }
  }

  /** Fills only what today has no value for: an entered value, a post-treatment value, a painful flag or an ad-hoc measure is never overwritten. */
  function repeatLastValues() {
    /** When the last note only repeated it, the day it was really measured goes along. */
    const dateOf = (prev: SessionMeasureEntry | undefined) => {
      const on = prev ? prev.measuredOn ?? previousDate : assessmentDate;
      return on ? { measuredOn: on } : {};
    };
    const next = [...measures];
    const indexOf = (key: string) => next.findIndex((m) => (m.findingId ?? m.name) === key);
    const seen = new Set<string>();
    for (const pin of pins) {
      seen.add(pin.id);
      const lastVal = prevByPin.get(pin.id)?.value || pin.value;
      if (!lastVal) continue;
      const prevSided = prevByPin.get(pin.id);
      const measured = dateOf(prevSided && (prevSided.value || hasSides(prevSided)) ? prevSided : undefined);
      const sides = prevSided && hasSides(prevSided)
        ? {
          ...(prevSided.measureId ? { measureId: prevSided.measureId } : {}),
          ...(prevSided.involved ? { involved: prevSided.involved } : {}),
          right: prevSided.right,
          left: prevSided.left,
        }
        : {};
      const i = indexOf(pin.id);
      if (i >= 0) {
        if (next[i].value.trim() || hasSides(next[i])) continue;
        next[i] = { ...next[i], value: lastVal, ...sides, carried: true, ...measured };
      } else {
        next.push({
          findingId: pin.id,
          name: pin.name,
          unit: (prevSided?.unit ?? inferUnit(pin).trim()) || undefined,
          value: lastVal,
          ...sides,
          carried: true,
          ...measured,
        });
      }
    }
    for (const prev of previousMeasures ?? []) {
      const key = prev.findingId ?? prev.name;
      if (seen.has(key) || (!prev.value && !hasSides(prev))) continue;
      const sides = hasSides(prev)
        ? {
            ...(prev.measureId ? { measureId: prev.measureId } : {}),
            ...(prev.involved ? { involved: prev.involved } : {}),
            right: prev.right,
            left: prev.left,
          }
        : {};
      const i = indexOf(key);
      if (i >= 0) {
        if (next[i].value.trim() || hasSides(next[i])) continue;
        next[i] = { ...next[i], value: prev.value, ...sides, carried: true, ...dateOf(prev) };
      } else {
        next.push({
          ...(prev.findingId ? { findingId: prev.findingId } : {}),
          ...sides,
          name: prev.name,
          ...(prev.unit ? { unit: prev.unit } : {}),
          value: prev.value,
          carried: true,
          ...dateOf(prev),
        });
      }
    }
    onChangeMeasures(next);
  }

  function addAdHocMeasure(name: string, unit = '', measureId?: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setExpanded(true);
    if (measures.some((m) => m.name.toLowerCase() === trimmed.toLowerCase())) return;
    onChangeMeasures([
      ...measures,
      {
        ...(measureId ? { measureId } : {}),
        name: trimmed,
        ...(unit ? { unit } : {}),
        value: '',
      },
    ]);
  }

  /** Gives a plain "ROM" row its real name; what was typed in it stays. */
  function nameRow(oldName: string, name: string, unit: string) {
    if (measures.some((m) => m.name.toLowerCase() === name.toLowerCase())) return;
    onChangeMeasures(measures.map((m) => (m.name === oldName && !m.findingId ? { ...m, name, unit: unit || undefined } : m)));
    setRecheckOpen((prev) => (prev.has(oldName) ? new Set([...prev, name]) : prev));
    setNamingRow(null);
  }

  function addPicked(kind: MeasureKind, name: string, unit: string) {
    // An empty plain row of this kind is the one being filled in, not a second measure.
    const empty = measures.find((m) => !m.findingId && vagueKind(m.name) === kind && !m.value && !m.afterValue && !m.painful);
    if (empty) nameRow(empty.name, name, unit);
    else addAdHocMeasure(name, unit);
  }

  function updateAdHocMeasure(name: string, patch: Partial<SessionMeasureEntry>) {
    onChangeMeasures(
      measures.map((m) =>
        m.name === name && (!m.findingId || !pinIds.has(m.findingId))
          ? { ...m, ...patch, ...carriedAfter(m, patch), ...testedToday(patch) }
          : m
      )
    );
  }

  function removeAdHocMeasure(name: string) {
    onChangeMeasures(
      measures.filter((m) => !(m.name === name && (!m.findingId || !pinIds.has(m.findingId))))
    );
  }

  // Baseline scales with no entry yet today, carried forward empty with "last" beside them.
  const enteredScaleIds = new Set(outcomes.map((o) => o.id));
  const rescoreEntries = carryOutcomes(baselineOutcomes).filter((o) => !enteredScaleIds.has(o.id));

  // Adapter payload for reusing Assessment's OutcomeMeasuresBlock on progress reviews
  const syntheticAssessmentPayload: AssessmentPayloadV14 = {
    ...emptyPayloadV14(),
    chiefComplaint: {
      ...emptyPayloadV14().chiefComplaint,
      anatomicalRegion: assessmentRegion,
    },
    outcomes: [...outcomes],
  };

  return (
    <section
      aria-label="O — Objective"
      className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
            O
          </span>
          <h2 className="text-sm font-semibold text-[var(--ink)]">Objective</h2>
          {isKneeCase && (
            <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
              Knee ROM arc (ext–flex)
            </span>
          )}
        </div>
        {isOpen && (pins.length > 0 || (previousMeasures?.length ?? 0) > 0) && !readOnly && (
          <Button type="button" className={pillAccent} onClick={repeatLastValues}>
            Repeat last values
          </Button>
        )}
      </div>

      <div className="space-y-3 p-4">
        {!isOpen ? (
          <div className="flex flex-wrap items-center gap-2">
            {pins.length > 0 && (
              <Button type="button" className={revealChipCls} onClick={() => setExpanded(true)}>
                + Measure key signs ({pins.length})
              </Button>
            )}
            <Button type="button" className={revealChipCls} onClick={() => setExpanded(true)}>
              + Add measure
            </Button>
            <Button
              type="button"
              className={revealChipCls}
              onClick={() => {
                setExpanded(true);
                setShowExamNote(true);
              }}
            >
              + Add exam note
            </Button>
          </div>
        ) : (
          <>
            {pins.length === 0 && adHocMeasures.length === 0 && (
              <p className="text-xs text-[var(--muted)]">
                No pinned measures from assessment yet — tap a measure pill below or use the exam note.
              </p>
            )}
            {pins.length > 0 && (
              <div className="space-y-2.5">
                {pins.map((pin) => {
                  const entry = entryByPin.get(pin.id);
                  const sidedId = sportsOn ? pinMeasureId(pin) : undefined;
                  if (sports && sidedId && isPerLegTest(sidedId)) {
                    return (
                      <div
                        key={pin.id}
                        className={`rounded-lg border p-3 ${
                          isRepeated(entry)
                            ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)]/50'
                            : 'border-[var(--border)] bg-[var(--paper)]/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="mb-1 flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                              <span>★ {pin.name}</span>
                              {entry && isRepeated(entry) && <RepeatedTag entry={entry} readOnly={readOnly} onTested={() => upsertMeasure(pin, { carried: false })} />}
                            </div>
                            <SidedFields
                              name={pin.name}
                              entry={entry}
                              involved={involved}
                              unit={inferUnit(pin).trim()}
                              sports={sports}
                              measureId={sidedId}
                              readOnly={readOnly}
                              onChange={(patch) => updateSidedPin(pin, sidedId, patch)}
                            />
                          </div>
                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={Boolean(entry?.painful)}
                            onClick={() => upsertMeasure(pin, { painful: !entry?.painful })}
                            className={
                              entry?.painful
                                ? pillSmDanger
                                : 'min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--rust)]'
                            }
                          >
                            Painful
                          </Button>
                        </div>
                      </div>
                    );
                  }
                  if (entry && hasSides(entry)) {
                    return (
                      <div
                        key={pin.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3"
                      >
                        <div className="mb-1 text-sm font-medium text-[var(--ink)]">★ {pin.name}</div>
                        <SidedReadOnly entry={entry} />
                      </div>
                    );
                  }
                  const lastStr = lastDisplayFor(pin);
                  const unit = inferUnit(pin);
                  const isDynamometry = pin.kind === 'mmt' && (unit === ' N' || unit === ' kg' || unit === ' lb');
                  const isMmtGrade = pin.kind === 'mmt' && !isDynamometry;
                  const delta = entry?.value ? formatDelta(entry.value, lastStr, unit) : null;
                  const showAfter = recheckOpen.has(pin.id);

                  return (
                    <div
                      key={pin.id}
                      className={`rounded-lg border p-3 ${
                        isRepeated(entry)
                          ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)]/50'
                          : 'border-[var(--border)] bg-[var(--paper)]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                            <span>★ {pin.name}</span>
                            {entry && isRepeated(entry) && <RepeatedTag entry={entry} readOnly={readOnly} onTested={() => upsertMeasure(pin, { carried: false })} />}
                          </div>
                          <div className="text-xs text-[var(--muted)]">
                            Last: <strong className="font-num text-[var(--ink)]">{lastStr}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {pin.kind === 'rom' && (
                            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
                              <Button
                                type="button"
                                disabled={readOnly}
                                aria-label={`Decrease ${pin.name}`}
                                onClick={() => stepRom(pin, -5)}
                                className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)] hover:bg-[var(--teal-light)]"
                              >
                                −
                              </Button>
                              <input
                                type="text"
                                aria-label={pin.name}
                                disabled={readOnly}
                                value={entry?.value ?? ''}
                                placeholder="—"
                                onChange={(e) => upsertMeasure(pin, { value: e.target.value })}
                                className="font-num w-16 border-0 bg-transparent text-center text-sm font-semibold text-[var(--ink)] focus:outline-none"
                              />
                              <Button
                                type="button"
                                disabled={readOnly}
                                aria-label={`Increase ${pin.name}`}
                                onClick={() => stepRom(pin, 5)}
                                className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)] hover:bg-[var(--teal-light)]"
                              >
                                +
                              </Button>
                            </div>
                          )}

                          {isDynamometry && (
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={pin.name}
                              disabled={readOnly}
                              value={entry?.value ?? ''}
                              placeholder={unit.trim()}
                              onChange={(e) => upsertMeasure(pin, { value: e.target.value })}
                              className="font-num min-h-8 w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-center text-sm font-semibold text-[var(--ink)]"
                            />
                          )}

                          {isMmtGrade && (
                            <div className="flex flex-wrap gap-1" role="group" aria-label={pin.name}>
                              {MMT_CHIPS.map((g) => {
                                const val = `${g}/5`;
                                const active = entry?.value === val;
                                return (
                                  <Button
                                    key={g}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={active}
                                    onClick={() => upsertMeasure(pin, { value: active ? '' : val })}
                                    className={`min-h-8 min-w-8 rounded-full border px-2 text-xs font-semibold ${
                                      active
                                        ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                                    }`}
                                  >
                                    {g}
                                  </Button>
                                );
                              })}
                            </div>
                          )}

                          {pin.kind === 'func' && (
                            <div className="flex flex-wrap gap-1" role="group" aria-label={pin.name}>
                              {FUNC_CHIPS.map((opt) => {
                                const active = entry?.value === opt;
                                return (
                                  <Button
                                    key={opt}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={active}
                                    onClick={() => upsertMeasure(pin, { value: active ? '' : opt })}
                                    className={`min-h-8 rounded-full border px-2.5 text-xs font-semibold ${
                                      active
                                        ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                                    }`}
                                  >
                                    {opt}
                                  </Button>
                                );
                              })}
                            </div>
                          )}

                          {lastStr !== '—' && !readOnly && (
                            <Button
                              type="button"
                              onClick={() => upsertMeasure(pin, { value: lastStr })}
                              className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                            >
                              Same
                            </Button>
                          )}

                          {delta && (
                            <span className="font-num rounded-full bg-[var(--teal-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal-strong)]">
                              {delta}
                            </span>
                          )}

                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={Boolean(entry?.painful)}
                            onClick={() => upsertMeasure(pin, { painful: !entry?.painful })}
                            className={
                              entry?.painful
                                ? pillSmDanger
                                : 'min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--rust)]'
                            }
                          >
                            Painful
                          </Button>

                          {pin.kind === 'rom' && !readOnly && (
                            <Button
                              type="button"
                              onClick={() =>
                                setRecheckOpen((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(pin.id)) next.delete(pin.id);
                                  else next.add(pin.id);
                                  return next;
                                })
                              }
                              className={revealChipCls}
                            >
                              + Post-treatment
                            </Button>
                          )}
                        </div>
                      </div>

                      {showAfter && pin.kind === 'rom' && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--border)] pt-2 text-xs">
                          <span className="font-medium text-[var(--muted)]">Post-treatment:</span>
                          <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-label={`Decrease post-treatment ${pin.name}`}
                              onClick={() => stepRom(pin, -5, true)}
                              className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)]"
                            >
                              −
                            </Button>
                            <input
                              type="text"
                              aria-label={`${pin.name} post-treatment`}
                              disabled={readOnly}
                              value={entry?.afterValue ?? ''}
                              placeholder="—"
                              onChange={(e) => upsertMeasure(pin, { afterValue: e.target.value })}
                              className="font-num w-16 border-0 bg-transparent text-center text-sm font-semibold text-[var(--ink)] focus:outline-none"
                            />
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-label={`Increase post-treatment ${pin.name}`}
                              onClick={() => stepRom(pin, 5, true)}
                              className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)]"
                            >
                              +
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ad-hoc / session-added measures */}
            {adHocMeasures.length > 0 && (
              <div className="space-y-2">
                {adHocMeasures.map((m) => {
                  const key = m.findingId ?? m.name;
                  const lastStr =
                    prevByPin.get(key)?.value ||
                    (sports && m.measureId
                      ? (() => {
                          const r = latestReading(sports.episode, m.measureId);
                          return r?.value !== undefined ? String(r.value) : undefined;
                        })()
                      : undefined);
                  const showAfter = recheckOpen.has(key);
                  if (sportsOn && sports && m.measureId && isPerLegTest(m.measureId)) {
                    return (
                      <div key={m.name} className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                              <span>{m.name}</span>
                              {isRepeated(m) && <RepeatedTag entry={m} readOnly={readOnly} onTested={() => updateAdHocMeasure(m.name, { carried: false })} />}
                            </div>
                            <SidedFields
                              name={m.name}
                              entry={m}
                              involved={involved}
                              unit={m.unit ?? measureDef(m.measureId)?.unit ?? ''}
                              sports={sports}
                              measureId={m.measureId}
                              readOnly={readOnly}
                              onChange={(patch) => updateAdHocMeasure(m.name, withSides(m, patch))}
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-pressed={Boolean(m.painful)}
                              onClick={() => updateAdHocMeasure(m.name, { painful: !m.painful })}
                              className={
                                m.painful
                                  ? pillSmDanger
                                  : 'min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--rust)]'
                              }
                            >
                              Painful
                            </Button>
                            {!readOnly && (
                              <Button
                                type="button"
                                aria-label={`Remove ${m.name}`}
                                onClick={() => removeAdHocMeasure(m.name)}
                                className="px-1.5 text-sm font-bold text-[var(--muted)] hover:text-[var(--rust)]"
                              >
                                ×
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }
                  if (m.measureId && hasSides(m)) {
                    return (
                      <div key={m.name} className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="mb-1 text-sm font-medium text-[var(--ink)]">{m.name}</div>
                            <SidedReadOnly entry={m} />
                          </div>
                          {!readOnly && (
                            <Button
                              type="button"
                              aria-label={`Remove ${m.name}`}
                              onClick={() => removeAdHocMeasure(m.name)}
                              className="px-1.5 text-sm font-bold text-[var(--muted)] hover:text-[var(--rust)]"
                            >
                              ×
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={m.name}
                      className={`rounded-lg border p-3 ${
                        isRepeated(m)
                          ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)]/50'
                          : 'border-[var(--border)] bg-[var(--paper)]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                            <span>{m.name}</span>
                            {!readOnly && !m.findingId && vagueKind(m.name) && (
                              <Button
                                type="button"
                                aria-expanded={namingRow === m.name}
                                className={revealChipCls}
                                onClick={() => {
                                  setNamingRow(namingRow === m.name ? null : m.name);
                                  setPicker(null);
                                }}
                              >
                                {m.name === 'Balance' ? 'Choose test' : m.name === 'Tone (MAS)' ? 'Choose muscle' : 'Choose region'}
                              </Button>
                            )}
                            {isRepeated(m) && <RepeatedTag entry={m} readOnly={readOnly} onTested={() => updateAdHocMeasure(m.name, { carried: false })} />}
                          </div>
                          {lastStr && (
                            <div className="text-xs text-[var(--muted)]">
                              Last: <strong className="font-num text-[var(--ink)]">{lastStr}</strong>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={m.name}
                            disabled={readOnly}
                            value={m.value}
                            placeholder={valuePlaceholder(m)}
                            onChange={(e) => updateAdHocMeasure(m.name, { value: e.target.value })}
                            className="font-num min-h-8 w-36 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--ink)]"
                          />
                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={Boolean(m.painful)}
                            onClick={() => updateAdHocMeasure(m.name, { painful: !m.painful })}
                            className={
                              m.painful
                                ? pillSmDanger
                                : 'min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--rust)]'
                            }
                          >
                            Painful
                          </Button>
                          {!readOnly && (
                            <>
                              <Button
                                type="button"
                                onClick={() =>
                                  setRecheckOpen((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(key)) next.delete(key);
                                    else next.add(key);
                                    return next;
                                  })
                                }
                                className={revealChipCls}
                              >
                                + Post-treatment
                              </Button>
                              <Button
                                type="button"
                                aria-label={`Remove ${m.name}`}
                                onClick={() => removeAdHocMeasure(m.name)}
                                className="px-1.5 text-sm font-bold text-[var(--muted)] hover:text-[var(--rust)]"
                              >
                                ×
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                      {namingRow === m.name && !readOnly && (
                        <SessionMeasurePicker
                          kind={vagueKind(m.name) ?? 'rom'}
                          title={m.name}
                          defaultRegion={assessmentRegion}
                          defaultSide={assessmentSide}
                          addedNames={new Set(measures.map((x) => x.name.toLowerCase()))}
                          onAdd={(name, unit) => nameRow(m.name, name, unit)}
                          onClose={() => setNamingRow(null)}
                        />
                      )}
                      {showAfter && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--border)] pt-2 text-xs">
                          <span className="font-medium text-[var(--muted)]">Post-treatment:</span>
                          <input
                            type="text"
                            aria-label={`${m.name} post-treatment`}
                            disabled={readOnly}
                            value={m.afterValue ?? ''}
                            placeholder="Post value"
                            onChange={(e) => updateAdHocMeasure(m.name, { afterValue: e.target.value })}
                            className="font-num min-h-8 w-36 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--ink)]"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {sportsOn && sports && !readOnly && (
              <div className="space-y-1.5">
                {sports.involved === null && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                    <span>Involved leg:</span>
                    {(['R', 'L'] as const).map((side) => (
                      <Button
                        key={side}
                        type="button"
                        aria-pressed={chosenSide === side}
                        onClick={() => chooseInvolved(side)}
                        className={`min-h-8 rounded-full border px-3 font-medium ${
                          chosenSide === side
                            ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                        }`}
                      >
                        {side === 'R' ? 'Right' : 'Left'}
                      </Button>
                    ))}
                  </div>
                )}
                {!showAddTest ? (
                  <Button type="button" className={revealChipCls} onClick={() => setShowAddTest(true)}>
                    + Add test
                  </Button>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label="Search tests"
                        value={testQuery}
                        onChange={(e) => setTestQuery(e.target.value)}
                        placeholder="Search tests, e.g. hop, quad, sprint…"
                        className="min-w-[12rem] max-w-[24rem] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      />
                      <Button
                        type="button"
                        className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                        onClick={() => {
                          setShowAddTest(false);
                          setTestQuery('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {searchLibrary(testQuery)
                        .filter((t) => isSessionTest(t.measureId) && !hasTest(t.measureId))
                        .map((t) => (
                          <Button
                            key={t.measureId}
                            type="button"
                            onClick={() => addTest(t.measureId)}
                            className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                          >
                            {testName(t.measureId)}
                          </Button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pills to add other measures */}
            {!readOnly && (
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Add measure
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_MEASURE_PILLS.map((pill) => {
                    const open = picker === pill.kind;
                    return (
                      <Button
                        key={pill.kind}
                        type="button"
                        aria-expanded={open}
                        onClick={() => {
                          setPicker(open ? null : pill.kind);
                          setNamingRow(null);
                          setShowAddCustom(false);
                        }}
                        className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                          open
                            ? 'border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                        }`}
                      >
                        + {pill.name}
                      </Button>
                    );
                  })}
                  {!showAddCustom && (
                    <Button
                      type="button"
                      className={revealChipCls}
                      onClick={() => {
                        setShowAddCustom(true);
                        setPicker(null);
                      }}
                    >
                      + Custom measure
                    </Button>
                  )}
                </div>
                {picker && (
                  <SessionMeasurePicker
                    key={picker}
                    kind={picker}
                    title={QUICK_MEASURE_PILLS.find((q) => q.kind === picker)?.name ?? 'measure'}
                    defaultRegion={assessmentRegion}
                    defaultSide={assessmentSide}
                    addedNames={new Set(measures.map((m) => m.name.toLowerCase()))}
                    onAdd={(name, unit) => addPicked(picker, name, unit)}
                    onClose={() => setPicker(null)}
                  />
                )}
                {showAddCustom && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Custom measure name"
                      value={customMeasureName}
                      onChange={(e) => setCustomMeasureName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addAdHocMeasure(customMeasureName);
                          setCustomMeasureName('');
                          setShowAddCustom(false);
                        }
                      }}
                      placeholder="e.g., Cervical rot R, 10MWT, Grip strength…"
                      className="min-w-[12rem] flex-1 max-w-[24rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                    />
                    <Button
                      type="button"
                      className={pillAccent}
                      onClick={() => {
                        addAdHocMeasure(customMeasureName);
                        setCustomMeasureName('');
                        setShowAddCustom(false);
                      }}
                    >
                      Add
                    </Button>
                    <Button
                      type="button"
                      className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                      onClick={() => {
                        setShowAddCustom(false);
                        setCustomMeasureName('');
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            )}

            {isProgressReview && (
              <div className="border-t border-[var(--border)] pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Outcome measures
                </p>
                {rescoreEntries.length > 0 && !readOnly && (
                  <Button
                    type="button"
                    className={`${revealChipCls} mb-2`}
                    onClick={() => onChangeOutcomes([...outcomes, ...rescoreEntries])}
                  >
                    + Re-score assessment scales ({rescoreEntries.length})
                  </Button>
                )}
                <AssessmentUndoProvider>
                  <OutcomeMeasuresBlock
                    payload={syntheticAssessmentPayload}
                    readOnly={readOnly}
                    onChange={(updater) => {
                      const nextPayload = updater(syntheticAssessmentPayload);
                      onChangeOutcomes(nextPayload.outcomes ?? []);
                    }}
                  />
                </AssessmentUndoProvider>
              </div>
            )}

            {!showExamNote && !readOnly ? (
              <Button type="button" className={revealChipCls} onClick={() => setShowExamNote(true)}>
                + Add exam note
              </Button>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--muted)]">
                  Examination note (optional)
                </label>
                <textarea
                  rows={2}
                  disabled={readOnly}
                  value={objectiveText}
                  onChange={(e) => onChangeObjective(e.target.value)}
                  placeholder="Findings on examination this session…"
                  className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
