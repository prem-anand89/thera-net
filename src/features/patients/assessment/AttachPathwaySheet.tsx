import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { Field, inputCls, SheetDialog } from '@/components/ui';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { patientAge } from '@/domain/athleteProfile';
import { ACL_TEMPLATE_V1, resolveTemplate } from '@/domain/sports/aclTemplate';
import { EXTERNAL_MEASURE_IDS, externalMeasureName, externalMeasureUnit, externalRow, markJoined, type ExternalResultInput } from '@/domain/sports/join';
import { defaultStatus, suggestedStartPhase, type PathwayRecord } from '@/domain/sports/pathway';
import { parseSurgeryDate, weeksSinceSurgery } from '@/domain/sports/time';
import type { Graft, OtherProcedure, PathwayKind, PathwayStatus, PhaseNumber, Side, TestRow } from '@/domain/sports/types';
import { formatDateDMY } from '@/domain/fiscalYear';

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
const PHASES: PhaseNumber[] = [0, 1, 2, 3, 4, 5];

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
  /** The note shows ACL surgery already happened (History row or the complaint's post-surgical block). */
  postOpEvidence: boolean;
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
    postOpEvidence: Boolean(surgery) || ccSurgery,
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
  const box = `${inputCls} border-[var(--muted)] text-center font-num`;
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label="Day"
        placeholder="DD"
        className={`${box} w-16`}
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
        className={`${box} w-16`}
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
        className={`${box} w-24`}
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
function OutsideResults({ rows, onChange, today }: { rows: ExternalResultInput[]; onChange: (rows: ExternalResultInput[]) => void; today: string }) {
  const [measureId, setMeasureId] = useState<string>(EXTERNAL_MEASURE_IDS[0]);
  const [date, setDate] = useState('');
  const [dateKey, setDateKey] = useState(0);
  const [right, setRight] = useState('');
  const [left, setLeft] = useState('');
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  const draft: ExternalResultInput = { measureId, date, right: num(right), left: num(left) };
  const valid = externalRow(draft, today) !== null;
  const unit = externalMeasureUnit(measureId);
  const badNumber = [right, left].some((v) => v.trim() !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0));
  const future = /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today;
  function add() {
    if (!valid) return;
    onChange([...rows, draft]);
    setRight('');
    setLeft('');
    setDate('');
    setDateKey((k) => k + 1);
  }
  return (
    <div data-testid="outside-results" className="space-y-2">
      <p className="text-hint text-[var(--muted)]">From a report or another clinic. Month-only dates are not enough: type the full test date.</p>
      {rows.length > 0 && (
        <ul className="space-y-1">
          {rows.map((r, i) => (
            <li key={`${r.measureId}-${r.date}-${i}`} className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 text-sm">
              <span>
                {externalMeasureName(r.measureId)} · {formatDateDMY(r.date)} · R {r.right ?? '–'} · L {r.left ?? '–'}
              </span>
              <Button type="button" aria-label={`Remove ${externalMeasureName(r.measureId)} result`} className="min-h-11 px-2 text-[var(--rust)] underline" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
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
      <SurgeryDateField key={dateKey} label="Test date" value={date} onChange={setDate} />
      {future && <p role="alert" className="text-xs text-[var(--rust-text)]">The test date is after today</p>}
      <div className="flex gap-2">
        <Field label={`Right (${unit})`} htmlFor="outside-right">
          <input id="outside-right" inputMode="decimal" autoComplete="off" className={inputCls} value={right} onChange={(e) => setRight(e.target.value)} />
        </Field>
        <Field label={`Left (${unit})`} htmlFor="outside-left">
          <input id="outside-left" inputMode="decimal" autoComplete="off" className={inputCls} value={left} onChange={(e) => setLeft(e.target.value)} />
        </Field>
      </div>
      {badNumber && <p role="alert" className="text-xs text-[var(--rust-text)]">Type plain numbers, e.g. 145 or 145.5</p>}
      <p className="text-hint text-[var(--muted)]">{`Values in ${unit}, as the Battery records them. Convert first if the report used another unit.`}</p>
      <Button type="button" className="btn btn-secondary min-h-11" disabled={!valid} onClick={add}>
        Add result
      </Button>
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
  const [showAllPhases, setShowAllPhases] = useState(false);
  // null = not touched: a first note long after surgery defaults to joining (the earlier phases cannot have been seen here).
  const [joinPick, setJoinPick] = useState<boolean | null>(null);
  const [outside, setOutside] = useState<ExternalResultInput[]>([]);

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
  const joining = joinPick ?? (canJoin && autoPhase >= 2);
  const joined = canJoin && joining;
  const suggestedText = autoPhase === 0 ? 'pre-op' : `phase ${autoPhase}`;

  const startPhase = !editing && (
    <Group
      label="Starting phase"
      hint={phase === autoPhase
        ? `Suggested ${suggestedText} from the surgery date. Change it if the athlete's strength or control says otherwise.`
        : `You changed this from the suggested ${suggestedText}.`}
    >
      <div role="group" aria-label="Start phase" className="chip-row">
        {PHASES.filter((n) => !(nonop && n === 0)).map((n) => (
          <Button
            key={n}
            type="button"
            aria-pressed={phase === n}
            aria-label={`Phase ${n}`}
            className={`toggle-chip ${phase === n ? 'on' : ''}`}
            onClick={() => setPhasePick(n)}
          >
            {n === 0 ? 'Pre-op' : n}
          </Button>
        ))}
      </div>
    </Group>
  );
  const rtsNotes = (
    <>
      {floor !== null && age != null && age < 20 && (
        <p role="note" data-testid="pathway-under20" className="rounded-lg border border-[var(--amber,#d97706)] bg-[var(--amber-bg,#fffbeb)] px-3 py-2 text-sm text-[var(--ink)]">
          Under 20: re-injury risk is higher. Return-to-sport testing is usual from 9–12 months, with every criterion met. A reminder only; it never blocks.
        </p>
      )}
      {floor !== null && !(age != null && age < 20) && status === 'active' && (
        <p data-testid="pathway-soft-note" className="text-sm text-[var(--muted)]">
          {`RTS testing is usual from ${floor} months.`}
        </p>
      )}
    </>
  );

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
    const rows = joined ? outside.map((r) => externalRow(r, today)).filter((r): r is TestRow => r !== null) : [];
    onConfirm(out, rows.length ? rows : undefined);
  }

  return (
    <SheetDialog
      open
      title={existing ? 'Edit the ACL pathway' : 'Attach the ACL pathway'}
      wide
      onClose={onClose}
      footer={
        <>
          <Button type="button" className="btn btn-secondary" onClick={onClose}>
            Not now
          </Button>
          <Button type="button" className="btn btn-primary" disabled={!side || dateInvalid || (nonop && injuryInvalid)} onClick={confirm}>
            {editing ? 'Save changes' : `Confirm: start at phase ${phase}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-testid="attach-pathway-sheet">
        <Group label="Kind">
          <Chips
            label="Kind"
            options={KINDS}
            value={kind}
            onPick={(k) => {
              setKind(k);
              setPhasePick(null);
            }}
          />
        </Group>

        {!nonop && !editing && (
          <Group label="Status">
            <Chips
              label="Status"
              options={STATUSES}
              value={status}
              onPick={(s) => {
                setStatusPick(s);
                setPhasePick(null);
              }}
            />
          </Group>
        )}

        {canJoin && (
          <Group
            label="Joining from another clinic?"
            hint={joining
              ? 'Earlier phases show as not seen at this clinic. Without a pre-op baseline, LSI compares the legs only.'
              : 'Started here: without a pre-op result in this clinic, LSI compares the legs only.'}
          >
            <Chips
              label="Joining from another clinic"
              options={[{ value: 'no', label: 'No, started here' }, { value: 'yes', label: 'Yes, already in rehab' }]}
              value={joining ? 'yes' : 'no'}
              onPick={(v) => setJoinPick(v === 'yes')}
            />
          </Group>
        )}

        <Group label="Side">
          <Chips label="Side" options={[{ value: 'R' as Side, label: 'Right' }, { value: 'L' as Side, label: 'Left' }]} value={side} onPick={setSide} />
        </Group>

        {!nonop && (
          <>
            <Group label="Surgery date" hint={<>{ago ? <span>{ago}</span> : null}{ago ? ' · ' : ''}Day is optional (month only is fine).</>}>
              <SurgeryDateField
                value={surgeryDate || initial.surgeryYear}
                onInvalid={setDateInvalid}
                onChange={(d) => {
                  setSurgeryDate(d);
                  setPhasePick(null);
                }}
              />
              {dateInvalid && (
                <p role="alert" className="mt-1 text-xs text-[var(--rust-text)]">
                  Not a valid date
                </p>
              )}
            </Group>
            {startPhase}
            {rtsNotes}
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
        )}

        {nonop && (
          <Group label="Injury date (optional)" hint="Month alone is fine. Results from before it count as the healthy baseline.">
            <SurgeryDateField label="Injury date" value={injuryDate} onInvalid={setInjuryInvalid} onChange={setInjuryDate} />
            {injuryInvalid && (
              <p role="alert" className="mt-1 text-xs text-[var(--rust-text)]">
                Not a valid date
              </p>
            )}
          </Group>
        )}
        {nonop && startPhase}

        <section aria-label="What it adds" data-testid="pathway-preview">
          <h3 className="mb-1.5 text-label font-semibold text-[var(--muted)]">What it adds</h3>
          <ol className="space-y-1.5">
            {phases.filter((p) => showAllPhases || p.phase === phase).map((p) => {
              const here = p.phase === phase;
              const later = p.phase > phase;
              const tested = p.gates.map((g) => g.label).join(', ');
              return (
                <li
                  key={p.phase}
                  data-testid={`preview-phase-${p.phase}`}
                  data-current={here ? 'true' : undefined}
                  className={`rounded-lg border px-3 py-2 text-sm ${
                    here ? 'border-[var(--teal)] bg-[var(--teal-mist)]' : 'border-[var(--border)]'
                  } ${later ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--ink)]">{p.phase === 0 ? p.name : `${p.phase} ${p.name}`}</span>
                    {here && editing && <span className="text-xs text-[var(--teal-strong)]">current phase</span>}
                    {here && !editing && <span className="text-xs text-[var(--teal-strong)]">{joined ? 'joins here' : 'starts here'}</span>}
                    {later && <span className="text-xs text-[var(--muted)]">later</span>}
                    {joined && p.phase < phase && <span className="text-xs text-[var(--muted)]">not seen at this clinic</span>}
                  </div>
                  {tested && <p className="mt-0.5 text-xs text-[var(--muted)]">{tested}</p>}
                </li>
              );
            })}
          </ol>
          <Button
            type="button"
            aria-expanded={showAllPhases}
            className="mt-2 text-xs underline"
            onClick={() => setShowAllPhases((v) => !v)}
          >
            {showAllPhases ? 'Hide the other phases' : `Preview all ${phases.length} phases ▸`}
          </Button>
          {joined && (
            <div className="mt-3">
              <h3 className="mb-1.5 text-label font-semibold text-[var(--muted)]">Outside results (optional)</h3>
              <OutsideResults rows={outside} onChange={setOutside} today={today} />
            </div>
          )}
          <p className="mt-2 text-xs text-[var(--muted)]">Graft cautions and questionnaires come later.</p>
        </section>
      </div>
    </SheetDialog>
  );
}
