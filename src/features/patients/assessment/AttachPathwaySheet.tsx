import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { Field, inputCls, pillSmDanger, SheetDialog } from '@/components/ui';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { patientAge } from '@/domain/athleteProfile';
import { ACL_TEMPLATE_V1, resolveTemplate } from '@/domain/sports/aclTemplate';
import { goalText } from '@/domain/sports/goals';
import { EXTERNAL_MEASURE_IDS, externalMeasureName, externalMeasureUnit, externalRow, markJoined, type ExternalResultInput } from '@/domain/sports/join';
import { defaultStatus, suggestedStartPhase, type PathwayRecord } from '@/domain/sports/pathway';
import { parseSurgeryDate, weeksSinceSurgery } from '@/domain/sports/time';
import type { Graft, OtherProcedure, PathwayKind, PathwayStatus, PhaseNumber, Side, TestRow } from '@/domain/sports/types';
import { formatDateDMY } from '@/domain/fiscalYear';
import { goalPill } from './goalStyles';

const KINDS: { value: PathwayKind; label: string }[] = [
  { value: 'aclr', label: 'Primary ACLR' },
  { value: 'revision', label: 'Revision' },
  { value: 'nonop', label: 'Non-operative' },
];
const STATUSES: { value: PathwayStatus; label: string }[] = [
  { value: 'planned_surgery', label: 'Planned surgery' },
  { value: 'active', label: 'Post-op' },
];
const GRAFTS: { value: Graft; label: string }[] = [
  { value: 'bptb', label: 'BPTB' },
  { value: 'hamstring', label: 'Hamstring' },
  { value: 'quad_tendon', label: 'Quad tendon' },
  { value: 'allograft', label: 'Allograft' },
];
const PROCEDURES: { value: OtherProcedure; label: string }[] = [
  { value: 'meniscus_repair', label: 'Meniscus repair' },
  { value: 'mcl', label: 'MCL' },
  { value: 'cartilage', label: 'Cartilage' },
  { value: 'lateral_tenodesis', label: 'Lateral tenodesis' },
];

/** What the sheet starts with, read from the note (never overwrites what the physio typed: it only seeds state). */
export interface PathwayPrefill {
  kind: PathwayKind;
  side: Side | '';
  surgeryDate: string;
  /** Injury / onset date for a non-operative pathway ('' | YYYY-MM | YYYY-MM-DD). */
  injuryDate: string;
  graft: Graft | '';
  procedures: OtherProcedure[];
  surgeon: string;
  /** A year-only date ('2025') from History: seeds the Year box only (not a usable date). */
  surgeryYear: string;
  /** The note shows ACL surgery already happened (History row, After surgery in the complaint, or its words). */
  postOpEvidence: boolean;
}

/** "Right ACL reconstruction 3 weeks ago", "post-op ACLR": the words say the operation has happened. */
function saysOperated(text: string): boolean {
  if (/\b(planned|scheduled|awaiting|waiting for|pre-?op|before (the )?surgery|for surgery)\b/i.test(text)) return false;
  if (/\b(post-?\s?op(erative)?|post-?\s?surg\w*|s\/p|status post|operated|underwent)\b/i.test(text)) return true;
  return /reconstruct|\baclr\b|surgery|operation|\brepair/i.test(text) && /\b(after|since|following|ago)\b|\b(days?|weeks?|wks?|months?) (post|out)\b/i.test(text);
}

const ACL_RE = /\b(acl|aclr)\b|anterior cruciate/i;

function sideOf(s: unknown): Side | '' {
  if (typeof s !== 'string') return '';
  const t = s.trim().toLowerCase();
  return t === 'right' || t === 'r' ? 'R' : t === 'left' || t === 'l' ? 'L' : '';
}

/** A usable surgery date (YYYY-MM-DD or YYYY-MM) from a partial history / complaint date, else ''. */
function usableDate(s: unknown): string {
  if (typeof s !== 'string') return '';
  const t = s.trim();
  return parseSurgeryDate(t) ? t : '';
}

export function prefillFromPayload(payload: AssessmentPayloadV14): PathwayPrefill {
  const rec = payload.pathway;
  if (rec) {
    return {
      kind: rec.kind,
      side: rec.side,
      surgeryDate: rec.surgeryDate ?? '',
      injuryDate: rec.injuryDate ?? '',
      graft: rec.graft ?? '',
      procedures: rec.procedures ?? [],
      surgeon: rec.surgeon ?? '',
      surgeryYear: '',
      postOpEvidence: false,
    };
  }
  const cc = payload.chiefComplaint;
  const surgery = (payload.history?.surgeries ?? []).find(
    (s) => ACL_RE.test(s?.procedure ?? '') || ACL_RE.test(s?.detail ?? ''),
  );
  const text = [cc?.postSurgical?.procedure, cc?.postSurgical?.surgeryType, surgery?.procedure, surgery?.detail]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');
  const procedures: OtherProcedure[] = [];
  if (/menisc/i.test(text)) procedures.push('meniscus_repair');
  if (/\bmcl\b|medial collateral/i.test(text)) procedures.push('mcl');
  if (/cartilage|microfracture|chondral/i.test(text)) procedures.push('cartilage');
  if (/tenodesis|\blet\b|anterolateral/i.test(text)) procedures.push('lateral_tenodesis');
  const graft: Graft | '' = /bptb|patell?ar|bone.tendon/i.test(text)
    ? 'bptb'
    : /hamstring|semitendinosus|\bht\b/i.test(text)
      ? 'hamstring'
      : /quad/i.test(text)
        ? 'quad_tendon'
        : /allograft|donor/i.test(text)
          ? 'allograft'
          : '';
  const surgeryDate = usableDate(cc?.postSurgical?.surgeryDate) || usableDate(surgery?.date);
  const yearOnly = [cc?.postSurgical?.surgeryDate, surgery?.date]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .find((v) => /^\d{4}$/.test(v));
  const ccSurgery = ACL_RE.test(`${cc?.postSurgical?.procedure ?? ''} ${cc?.postSurgical?.surgeryType ?? ''}`);
  return {
    kind: /revision/i.test(text) ? 'revision' : 'aclr',
    side: sideOf(cc?.side) || sideOf(surgery?.side),
    surgeryDate,
    injuryDate: usableDate(cc?.injuryDate),
    surgeryYear: surgeryDate ? '' : (yearOnly ?? ''),
    postOpEvidence: Boolean(surgery) || ccSurgery || cc?.onset === 'Post-Surgical' || saysOperated(cc?.presentingProblem ?? ''),
    graft,
    procedures,
    surgeon: '',
  };
}

/** Typed Day / Month / Year. The day is optional (month only). Emits '' | YYYY-MM | YYYY-MM-DD, '' while incomplete or invalid. */
function SurgeryDateField({
  value,
  onChange,
  onInvalid,
  label = 'Surgery date',
}: {
  label?: string;
  value: string;
  onChange: (iso: string) => void;
  /** True while month and year are filled but the date does not exist (31/02, month 13). */
  onInvalid?: (invalid: boolean) => void;
}) {
  const split = (v: string) => {
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v);
    if (m) return { d: m[3] ?? '', m: m[2], y: m[1] };
    return /^\d{4}$/.test(v) ? { d: '', m: '', y: v } : { d: '', m: '', y: '' };
  };
  const [parts, setParts] = useState(() => split(value));
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const digits = (s: string, max: number) => s.replace(/\D/g, '').slice(0, max);

  function update(next: { d: string; m: string; y: string }) {
    setParts(next);
    const base = next.y.length === 4 && next.m ? `${next.y}-${next.m.padStart(2, '0')}` : '';
    const iso = base && next.d ? `${base}-${next.d.padStart(2, '0')}` : base;
    const ok = Boolean(iso && parseSurgeryDate(iso));
    onInvalid?.(Boolean(iso) && !ok);
    onChange(ok ? iso : '');
  }
  const box = `${inputCls} !px-2 text-center font-num`;
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label="Day"
        placeholder="DD"
        className={`${box} !w-14`}
        value={parts.d}
        onChange={(e) => {
          const d = digits(e.target.value, 2);
          update({ ...parts, d });
          if (d.length === 2) monthRef.current?.focus();
        }}
      />
      <span aria-hidden="true" className="text-[var(--muted)]">/</span>
      <input
        ref={monthRef}
        inputMode="numeric"
        autoComplete="off"
        aria-label="Month"
        placeholder="MM"
        className={`${box} !w-14`}
        value={parts.m}
        onChange={(e) => {
          const m = digits(e.target.value, 2);
          update({ ...parts, m });
          if (m.length === 2) yearRef.current?.focus();
        }}
      />
      <span aria-hidden="true" className="text-[var(--muted)]">/</span>
      <input
        ref={yearRef}
        inputMode="numeric"
        autoComplete="off"
        aria-label="Year"
        placeholder="YYYY"
        className={`${box} !w-20`}
        value={parts.y}
        onChange={(e) => update({ ...parts, y: digits(e.target.value, 4) })}
      />
    </div>
  );
}

function Chips<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | '' | readonly T[];
  onPick: (v: T) => void;
}) {
  const on = (v: T) => (Array.isArray(value) ? (value as readonly T[]).includes(v) : value === v);
  return (
    <div role="group" aria-label={label} className="chip-row">
      {options.map((o) => (
        <Button
          key={o.value}
          type="button"
          aria-pressed={on(o.value)}
          className={`toggle-chip ${on(o.value) ? 'on' : ''}`}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
}

/** A labelled group of controls (not a <label>, so the first chip's name stays its own). */
function Group({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-label font-medium text-[var(--muted)]">{label}</p>
      {children}
      {hint && <p className="mt-1 text-hint text-[var(--muted)]">{hint}</p>}
    </div>
  );
}

function when(date: string, today: string): string | null {
  const w = weeksSinceSurgery(date, today);
  if (!w) return null;
  const n = Math.abs(w.weeks);
  const unit = n === 1 ? 'week' : 'weeks';
  const about = w.approximate ? 'about ' : '';
  if (w.weeks < 0) return `${about}in ${n} ${unit}`;
  if (w.weeks === 0) return 'this week';
  return `${about}${n} ${unit} ago`;
}

/** Results typed in from another clinic's report (spec 6.9). Each becomes an external test row with its own date. */
function OutsideResults({ rows, onChange, onDraft, today }: {
  rows: ExternalResultInput[];
  onChange: (rows: ExternalResultInput[]) => void;
  /** The complete result still in the boxes, so starting the pathway without tapping Add does not lose it. */
  onDraft: (draft: ExternalResultInput | null) => void;
  today: string;
}) {
  const [measureId, setMeasureId] = useState<string>(EXTERNAL_MEASURE_IDS[0]);
  const [date, setDate] = useState('');
  const [dateKey, setDateKey] = useState(0);
  const [right, setRight] = useState('');
  const [left, setLeft] = useState('');
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  const draft: ExternalResultInput = { measureId, date, right: num(right), left: num(left) };
  const unit = externalMeasureUnit(measureId);
  const badNumber = [right, left].some((v) => v.trim() !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0));
  const valid = !badNumber && externalRow(draft, today) !== null;
  const future = /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today;
  useEffect(() => {
    onDraft(valid ? { measureId, date, right: num(right), left: num(left) } : null);
  }, [valid, measureId, date, right, left, onDraft]);
  function add() {
    if (!valid) return;
    onChange([...rows, draft]);
    setRight('');
    setLeft('');
    setDate('');
    setDateKey((k) => k + 1);
  }
  return (
    <div data-testid="outside-results" className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
      {rows.length > 0 && (
        <ul className="divide-y divide-[var(--border)]">
          {rows.map((r, i) => (
            <li key={`${r.measureId}-${r.date}-${i}`} className="flex items-center justify-between gap-2 py-1.5 text-sm first:pt-0">
              <span>
                {externalMeasureName(r.measureId)} · {formatDateDMY(r.date)} · R {r.right ?? '–'} · L {r.left ?? '–'}
              </span>
              <Button type="button" aria-label={`Remove ${externalMeasureName(r.measureId)} result`} className={`${pillSmDanger} pointer-coarse:min-h-11`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Test" htmlFor="outside-test">
        <select id="outside-test" className={inputCls} value={measureId} onChange={(e) => setMeasureId(e.target.value)}>
          {EXTERNAL_MEASURE_IDS.map((id) => <option key={id} value={id}>{externalMeasureName(id)}</option>)}
        </select>
      </Field>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <Group label="Test date (full date)">
          <SurgeryDateField key={dateKey} label="Test date" value={date} onChange={setDate} />
        </Group>
        <div className="flex gap-2">
          <div className="w-20">
            <Field label={`Right (${unit})`} htmlFor="outside-right">
              <input id="outside-right" inputMode="decimal" autoComplete="off" className={inputCls} value={right} onChange={(e) => setRight(e.target.value)} />
            </Field>
          </div>
          <div className="w-20">
            <Field label={`Left (${unit})`} htmlFor="outside-left">
              <input id="outside-left" inputMode="decimal" autoComplete="off" className={inputCls} value={left} onChange={(e) => setLeft(e.target.value)} />
            </Field>
          </div>
        </div>
      </div>
      {future && <p role="alert" className="text-xs text-[var(--rust-text)]">The test date is after today</p>}
      {badNumber && <p role="alert" className="text-xs text-[var(--rust-text)]">Type plain numbers, e.g. 145 or 145.5</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" className={goalPill} disabled={!valid} onClick={add}>
          Add result
        </Button>
        <p className="text-hint text-[var(--muted)]">{`Convert to ${unit} first if the report used another unit.`}</p>
      </div>
    </div>
  );
}

/**
 * The attach / edit sheet for the ACL pathway (spec 3 and 6.1). Confirm hands back the PathwayRecord; the caller
 * writes it to `payload.pathway`. "Not now" writes nothing. Dates are clinic dates; `today` is the clinic's today.
 */
export function AttachPathwaySheet({
  open,
  payload,
  patient,
  today,
  onClose,
  onConfirm,
}: {
  open: boolean;
  payload: AssessmentPayloadV14;
  patient: { age?: number | null; dateOfBirth?: string | null } | null | undefined;
  today: string;
  onClose: () => void;
  onConfirm: (record: PathwayRecord, outsideRows?: TestRow[]) => void;
}) {
  // Mounted fresh each time the sheet opens so the prefill is read once and typing is never overwritten.
  if (!open) return null;
  return <SheetBody payload={payload} patient={patient} today={today} onClose={onClose} onConfirm={onConfirm} />;
}

function SheetBody({
  payload,
  patient,
  today,
  onClose,
  onConfirm,
}: {
  payload: AssessmentPayloadV14;
  patient: { age?: number | null; dateOfBirth?: string | null } | null | undefined;
  today: string;
  onClose: () => void;
  onConfirm: (record: PathwayRecord, outsideRows?: TestRow[]) => void;
}) {
  const existing = payload.pathway;
  const initial = useMemo(() => prefillFromPayload(payload), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<PathwayKind>(initial.kind);
  const [statusPick, setStatusPick] = useState<PathwayStatus | null>(existing?.status ?? null);
  const [side, setSide] = useState<Side | ''>(initial.side);
  const [surgeryDate, setSurgeryDate] = useState(initial.surgeryDate);
  const [dateInvalid, setDateInvalid] = useState(false);
  const [injuryDate, setInjuryDate] = useState(initial.injuryDate);
  const [injuryInvalid, setInjuryInvalid] = useState(false);
  const [graft, setGraft] = useState<Graft | ''>(initial.graft);
  const [procedures, setProcedures] = useState<OtherProcedure[]>(initial.procedures);
  const [surgeon, setSurgeon] = useState(initial.surgeon);
  const [phasePick, setPhasePick] = useState<PhaseNumber | null>(existing?.phase ?? null);
  // null = not touched. Assumed only from the running phase on: in the first months a first visit may well be the first rehab.
  const [joinPick, setJoinPick] = useState<boolean | null>(null);
  const [outside, setOutside] = useState<ExternalResultInput[]>([]);
  const [outsideDraft, setOutsideDraft] = useState<ExternalResultInput | null>(null);
  const [showOutside, setShowOutside] = useState(false);

  const nonop = kind === 'nonop';
  // Editing keeps the status and phase: those change on the condition card, where a phase move asks why and is snapshotted.
  const editing = Boolean(existing);
  const status: PathwayStatus = existing
    ? (nonop && existing.status === 'planned_surgery' ? 'active' : existing.status)
    : nonop ? 'active' : (statusPick ?? defaultStatus(surgeryDate, kind, today, initial.postOpEvidence));
  const suggested = suggestedStartPhase(surgeryDate, kind, today);
  // Post-op with no usable date still starts in recovery, not pre-op.
  const autoPhase: PhaseNumber = status === 'planned_surgery' ? 0 : suggested === 0 ? 1 : suggested;
  const phase: PhaseNumber = existing
    ? (nonop && existing.phase === 0 ? 1 : existing.phase)
    : nonop && phasePick === 0 ? 1 : (phasePick ?? autoPhase);
  const template = resolveTemplate(kind);
  const phases = template.phases.filter((p) => !(nonop && p.phase === 0));
  const age = patientAge(patient, today);
  const floor = template.config.floorMonths;
  const ago = surgeryDate && !nonop ? when(surgeryDate, today) : null;
  // Only a new, active pathway can be a join: a planned surgery has no rehab elsewhere yet.
  const canJoin = !editing && status === 'active';
  const joining = joinPick ?? (canJoin && autoPhase >= 3);
  const joined = canJoin && joining;
  const phaseName = (n: PhaseNumber) => template.phases.find((p) => p.phase === n)!.name;
  const weeks = surgeryDate ? weeksSinceSurgery(surgeryDate, today)?.weeks : undefined;
  // Said only while it still lies ahead.
  const beforeFloor = floor !== null && (weeks === undefined || weeks < Math.round(floor * 4.345));
  const prefilled = !editing && Boolean(initial.side || initial.surgeryDate || initial.surgeryYear || initial.graft || initial.procedures.length);

  const startPhase = (
    <Group
      label="Starting phase"
      hint={phase === autoPhase
        ? nonop ? undefined : 'Suggested from the surgery date. Pick another if strength or control says otherwise.'
        : `The suggested start is ${phaseName(autoPhase)}.`}
    >
      <ol aria-label="Start phase" className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)]">
        {phases.map((p) => {
          const here = p.phase === phase;
          const tag = p.phase === autoPhase && !nonop ? 'Suggested' : !nonop && p.phase < phase ? 'Not seen here' : '';
          return (
            <li key={p.phase} data-testid={`phase-option-${p.phase}`} className={here ? 'bg-[var(--teal-mist)]' : ''}>
              <Button
                type="button"
                aria-pressed={here}
                aria-label={p.phase === 0 ? p.name : `Phase ${p.phase}: ${p.name}`}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left"
                onClick={() => setPhasePick(p.phase)}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                    here ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] text-[var(--muted)]'
                  }`}
                >
                  {p.phase === 0 ? '·' : p.phase}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${here ? 'font-semibold' : 'font-medium'} text-[var(--ink)]`}>{p.name}</span>
                  <span className="block text-hint text-[var(--muted)]">{p.typical}</span>
                </span>
                {tag && <span className={`shrink-0 text-xs ${tag === 'Suggested' ? 'font-medium text-[var(--teal-strong)]' : 'text-[var(--muted)]'}`}>{tag}</span>}
              </Button>
              {here && p.gates.length > 0 && (
                <p data-testid="phase-goals" className="pb-2.5 pl-[2.875rem] pr-3 text-xs text-[var(--muted)]">
                  <span className="font-medium text-[var(--ink)]">Goals:</span> {[...new Set(p.gates.map((g) => goalText(g).label.replace(', before testing', '')))].join(' · ')}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </Group>
  );
  const rtsNotes = floor !== null && (age != null && age < 20 ? (
    <p role="note" data-testid="pathway-under20" className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm text-[var(--ink)]">
      Under 20: re-injury risk is higher. Return-to-sport testing is usual from 9–12 months, with every goal met.
    </p>
  ) : status === 'active' && beforeFloor ? (
    <p data-testid="pathway-soft-note" className="text-hint text-[var(--muted)]">{`Return-to-sport testing is usual from ${floor} months after surgery.`}</p>
  ) : null);

  function confirm() {
    // Start from the existing record so confirmations, discharge reason, milestones and events survive an edit;
    // the edited fields are dropped first so a cleared one (graft, surgeon...) really clears.
    const {
      surgeryDate: _sd, injuryDate: _id, graft: _g, procedures: _p, surgeon: _su, ...keep
    } = existing ?? ({} as Partial<PathwayRecord>);
    void _sd; void _id; void _g; void _p; void _su;
    const record: PathwayRecord = {
      ...keep,
      kind,
      status,
      side: side || 'R',
      ...(nonop ? {} : surgeryDate ? { surgeryDate } : {}),
      // Only a non-operative pathway asks for the injury date here; a surgical one keeps the date it already had (a re-injury).
      ...(nonop ? (injuryDate ? { injuryDate } : {}) : existing?.injuryDate ? { injuryDate: existing.injuryDate } : {}),
      ...(!nonop && graft ? { graft } : {}),
      ...(!nonop && procedures.length ? { procedures } : {}),
      ...(!nonop && surgeon.trim() ? { surgeon: surgeon.trim() } : {}),
      phase,
      templateVersion: existing?.templateVersion ?? ACL_TEMPLATE_V1,
      attachedAt: existing?.attachedAt ?? new Date().toISOString(),
      milestones: existing?.milestones ?? [],
      events: existing?.events ?? [],
    };
    const out = joined ? markJoined(record, today) : record;
    const rows = joined ? [...outside, ...(showOutside && outsideDraft ? [outsideDraft] : [])].map((r) => externalRow(r, today)).filter((r): r is TestRow => r !== null) : [];
    onConfirm(out, rows.length ? rows : undefined);
  }

  const heading = 'text-sm font-semibold text-[var(--ink)]';
  const operation = !nonop && (
    <>
      <Group label="Graft">
        <Chips label="Graft" options={GRAFTS} value={graft} onPick={(g) => setGraft(graft === g ? '' : g)} />
      </Group>
      <Group label="Also done">
        <Chips
          label="Also done"
          options={PROCEDURES}
          value={procedures}
          onPick={(p) => setProcedures((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))}
        />
      </Group>
      <Field label="Surgeon" htmlFor="pathway-surgeon">
        <input
          id="pathway-surgeon"
          className={inputCls}
          value={surgeon}
          autoComplete="off"
          placeholder="e.g. Dr. Ramesh"
          onChange={(e) => setSurgeon(e.target.value)}
        />
      </Field>
    </>
  );

  return (
    <SheetDialog
      open
      title={existing ? 'Edit the ACL pathway' : 'Start the ACL pathway'}
      wide
      onClose={onClose}
      footer={
        <>
          <Button type="button" className="btn btn-secondary" onClick={onClose}>
            {editing ? 'Cancel' : 'Not now'}
          </Button>
          <Button type="button" className="btn btn-primary" disabled={!side || dateInvalid || (nonop && injuryInvalid)} onClick={confirm}>
            {editing ? 'Save changes' : phase === 0 ? 'Start at Pre-op' : `Start at phase ${phase}`}
          </Button>
        </>
      }
    >
      <div data-testid="attach-pathway-sheet">
        {prefilled && <p className="mb-3 text-sm text-[var(--muted)]">Filled in from the complaint and history. Check it before you start.</p>}
        <div className="grid items-start gap-x-8 gap-y-6 tab:grid-cols-2">
          <section aria-label="Injury and surgery" className="min-w-0 space-y-4">
            <h3 className={heading}>Injury and surgery</h3>
            <Group label="Knee" hint={side ? undefined : 'Pick the injured knee to continue.'}>
              <Chips label="Side" options={[{ value: 'R' as Side, label: 'Right' }, { value: 'L' as Side, label: 'Left' }]} value={side} onPick={setSide} />
            </Group>
            <Group label="Treatment">
              <Chips
                label="Treatment"
                options={KINDS}
                value={kind}
                onPick={(k) => {
                  setKind(k);
                  setPhasePick(null);
                }}
              />
            </Group>
            {!nonop && !editing && (
              <Group label="Stage">
                <Chips
                  label="Stage"
                  options={STATUSES}
                  value={status}
                  onPick={(s) => {
                    setStatusPick(s);
                    setPhasePick(null);
                  }}
                />
              </Group>
            )}
            {nonop ? (
              <Group label="Injury date (optional)" hint="Month and year are enough. Results from before it count as the healthy baseline.">
                <SurgeryDateField label="Injury date" value={injuryDate} onInvalid={setInjuryInvalid} onChange={setInjuryDate} />
                {injuryInvalid && <p role="alert" className="mt-1 text-xs text-[var(--rust-text)]">Not a valid date</p>}
              </Group>
            ) : (
              <Group label="Surgery date" hint="Day is optional.">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <SurgeryDateField
                    value={surgeryDate || initial.surgeryYear}
                    onInvalid={setDateInvalid}
                    onChange={(d) => {
                      setSurgeryDate(d);
                      setPhasePick(null);
                    }}
                  />
                  {ago && <span className="text-sm font-medium text-[var(--ink)]">{ago}</span>}
                </div>
                {dateInvalid && <p role="alert" className="mt-1 text-xs text-[var(--rust-text)]">Not a valid date</p>}
              </Group>
            )}
            {!editing && operation}
          </section>

          {editing ? (
            !nonop && (
              <section aria-label="Operation details" className="min-w-0 space-y-4">
                <h3 className={heading}>Operation details</h3>
                {operation}
              </section>
            )
          ) : (
            <section aria-label="Where to start" className="min-w-0 space-y-4 max-tab:border-t max-tab:border-[var(--border)] max-tab:pt-5">
              <h3 className={heading}>Where to start</h3>
              {canJoin && (
                <Group label="Rehab so far" hint={joining && phase > 1 ? 'You can add results from the other clinic below.' : undefined}>
                  <Chips
                    label="Rehab so far"
                    options={[{ value: 'no', label: 'Starting here' }, { value: 'yes', label: 'Began at another clinic' }]}
                    value={joining ? 'yes' : 'no'}
                    onPick={(v) => setJoinPick(v === 'yes')}
                  />
                </Group>
              )}
              {startPhase}
              {rtsNotes}
              {joined && (showOutside ? (
                <div>
                  <p className="mb-1.5 text-label font-medium text-[var(--muted)]">Results from the other clinic</p>
                  <OutsideResults rows={outside} onChange={setOutside} onDraft={setOutsideDraft} today={today} />
                </div>
              ) : (
                <Button type="button" className={goalPill} onClick={() => setShowOutside(true)}>+ Add their test results</Button>
              ))}
            </section>
          )}
        </div>
      </div>
    </SheetDialog>
  );
}
