import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { Field, inputCls, SectionCard } from '@/components/ui';
import type { Clinic } from '@/domain/types';
import { SAVED_NOTE_MS, SectionSaveBar } from '@/features/settings/settingsShared';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';

export const ATTENDANCE_RULES_CARD_ID = 'team-card-attendance-rules';

type AttendanceKey = 'attendanceLateGraceMin' | 'attendanceBufferMin' | 'attendanceLastChanceMin';

const ATTENDANCE_FIELDS: { key: AttendanceKey; label: string; hint?: string; max: number; fallback: number }[] = [
  {
    key: 'attendanceLateGraceMin',
    label: 'Late after',
    hint: 'Someone who clocks in later than this after their shift starts is marked Late.',
    max: 60,
    fallback: 10,
  },
  { key: 'attendanceBufferMin', label: 'Ask about clocking out after the shift ends', max: 720, fallback: 30 },
  {
    key: 'attendanceLastChanceMin',
    label: 'Close a forgotten clock-out after',
    hint: 'It closes at the scheduled end and is marked Auto-closed, please check.',
    max: 720,
    fallback: 120,
  },
];

const COMP_OFF_DEFAULT = 90;
const COMP_OFF_MAX = 365;

/** Whole days from 1 to 365, or null when it is not. Blank is the default. */
function parseExpiryDays(text: string): number | null {
  const t = text.trim();
  if (t === '') return COMP_OFF_DEFAULT;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= COMP_OFF_MAX ? n : null;
}

const MIN_THERAPISTS_MAX = 50;

/** Blank is null (no warning); whole numbers from 1 to 50; anything else is 'bad'. */
function parseMinTherapists(text: string): number | null | 'bad' {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return 'bad';
  const n = Number(t);
  return n >= 1 && n <= MIN_THERAPISTS_MAX ? n : 'bad';
}

const ORDER_MESSAGE = 'Must be later than "Ask about clocking out", or the question never comes first';

/** True when the clock-out question would come at or after the automatic close (both fields valid). */
function questionAfterClose(minutes: Record<AttendanceKey, string>): boolean {
  const ask = ATTENDANCE_FIELDS.find((f) => f.key === 'attendanceBufferMin');
  const close = ATTENDANCE_FIELDS.find((f) => f.key === 'attendanceLastChanceMin');
  if (!ask || !close) return false;
  const a = parseMinutes(minutes.attendanceBufferMin, ask.max, ask.fallback);
  const c = parseMinutes(minutes.attendanceLastChanceMin, close.max, close.fallback);
  return a !== null && c !== null && a >= c;
}

/** Whole minutes in range, or null when it is not. Blank is the default. */
function parseMinutes(text: string, max: number, fallback: number): number | null {
  const t = text.trim();
  if (t === '') return fallback;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? n : null;
}

/** The boxes as typed. Kept as text so a half-typed number is not changed under the person. */
type RuleTexts = Record<AttendanceKey | 'expiryDays' | 'minTherapists', string>;

function savedTexts(clinic: Clinic): RuleTexts {
  return {
    attendanceLateGraceMin: String(clinic.attendanceLateGraceMin ?? 10),
    attendanceBufferMin: String(clinic.attendanceBufferMin ?? 30),
    attendanceLastChanceMin: String(clinic.attendanceLastChanceMin ?? 120),
    expiryDays: String(clinic.compOffExpiryDays ?? COMP_OFF_DEFAULT),
    minTherapists: clinic.minTherapistsIn ? String(clinic.minTherapistsIn) : '',
  };
}

/**
 * Brings the card to the top and holds it there while what is above it finishes loading (the shifts arrive a moment
 * later and push it down). Lets go after two seconds, or as soon as the person scrolls. Returns a way to stop.
 */
function bringIntoView(el: HTMLElement): () => void {
  el.scrollIntoView({ block: 'start' });
  if (typeof ResizeObserver === 'undefined') return () => {};
  const watch = new ResizeObserver(() => el.scrollIntoView({ block: 'start' }));
  const own = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const stop = () => {
    watch.disconnect();
    window.clearTimeout(timer);
    own.forEach((e) => window.removeEventListener(e, stop));
  };
  const timer = window.setTimeout(stop, 2000);
  own.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  watch.observe(document.body);
  return stop;
}

/** The tab a Team link opens while this card is on screen: no tab named means Attendance. */
const teamTabOf = (search: unknown) => (search as { tab?: string }).tab ?? 'attendance';

/**
 * Team › Attendance → "Leave and attendance rules": when someone is late, what happens to a forgotten clock-out, how
 * long a comp-off lasts and how few therapists is too few. Admins only (the caller checks). Leaving with changes asks.
 */
export function AttendanceRulesCard({
  startClosed = false,
  reveal = false,
  onRevealed,
}: {
  /** Closed until opened, at the foot of the page where it is rarely needed. */
  startClosed?: boolean;
  /** Opens it and brings it into view (a link from Settings), then says so. */
  reveal?: boolean;
  onRevealed?: () => void;
}) {
  const clinic = useClinic();
  const fromClinic = useMemo(() => savedTexts(clinic), [clinic]);
  const fromClinicKey = JSON.stringify(fromClinic);
  // Only the boxes the person changed; the rest follow the clinic when it changes elsewhere.
  const [edits, setEdits] = useState<Partial<RuleTexts>>({});
  // What was just written, until the clinic row comes back with it.
  const [written, setWritten] = useState<RuleTexts | null>(null);
  useEffect(() => setWritten(null), [fromClinicKey]);
  const base = written ?? fromClinic;
  const texts: RuleTexts = { ...base, ...edits };
  const dirty = (Object.keys(edits) as (keyof RuleTexts)[]).some((k) => edits[k] !== base[k]);

  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rangeShown, setRangeShown] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), SAVED_NOTE_MS);
    return () => clearTimeout(t);
  }, [saved]);

  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      if (!dirtyRef.current) return false;
      if (next.pathname === current.pathname && teamTabOf(next.search) === teamTabOf(current.search)) return false;
      return !confirm('You have unsaved changes in Leave and attendance rules. Leave without saving?');
    },
    enableBeforeUnload: () => dirtyRef.current,
  });

  const [opened, setOpened] = useState(0);
  const revealed = useRef(onRevealed);
  revealed.current = onRevealed;
  const stopHolding = useRef<() => void>(() => {});
  useEffect(() => () => stopHolding.current(), []);
  useEffect(() => {
    if (!reveal) return;
    setOpened((n) => n + 1);
    const el = document.getElementById(ATTENDANCE_RULES_CARD_ID);
    if (el) {
      stopHolding.current = bringIntoView(el);
      el.classList.add('settings-card-highlight');
      window.setTimeout(() => el.classList.remove('settings-card-highlight'), 1600);
    }
    revealed.current?.();
  }, [reveal]);

  const set = (key: keyof RuleTexts, text: string) => {
    setSaved(false);
    setEdits((e) => ({ ...e, [key]: text }));
  };

  async function save() {
    const values = {} as Record<AttendanceKey, number>;
    let bad = questionAfterClose(texts);
    for (const f of ATTENDANCE_FIELDS) {
      const n = parseMinutes(texts[f.key], f.max, f.fallback);
      if (n === null) bad = true;
      else values[f.key] = n;
    }
    const days = parseExpiryDays(texts.expiryDays);
    const minIn = parseMinTherapists(texts.minTherapists);
    if (bad || days === null || minIn === 'bad') {
      setRangeShown(true);
      return;
    }
    setRangeShown(false);
    setBusy(true);
    setError(null);
    try {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      const next = { ...current, ...values, compOffExpiryDays: days, minTherapistsIn: minIn, updatedAt: new Date().toISOString() };
      await repos.clinics.put(next);
      setWritten(savedTexts(next));
      setEdits({});
      setSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const box = (key: keyof RuleTexts, placeholder?: string) => (
    <input
      type="text"
      inputMode="numeric"
      className={`font-num ${inputCls} max-w-[8rem]`}
      value={texts[key]}
      placeholder={placeholder}
      onChange={(e) => set(key, e.target.value)}
    />
  );
  const problem = (text: string) => <p className="mt-1 text-hint text-[var(--rust)]">{text}</p>;

  return (
    <SectionCard
      id={ATTENDANCE_RULES_CARD_ID}
      title="Leave and attendance rules"
      plain
      collapsible={startClosed}
      startCollapsed={startClosed && !reveal}
      expandSignal={opened}
    >
      <fieldset disabled={busy} className="contents">
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-4 tab:grid-cols-2">
          {ATTENDANCE_FIELDS.map((f) => {
            const bad = rangeShown && parseMinutes(texts[f.key], f.max, f.fallback) === null;
            return (
              <div key={f.key}>
                <Field label={`${f.label} (minutes)`} hint={f.hint}>
                  {box(f.key, String(f.fallback))}
                </Field>
                {bad && problem(`Between 0 and ${f.max} minutes`)}
                {!bad && rangeShown && f.key === 'attendanceLastChanceMin' && questionAfterClose(texts) && problem(ORDER_MESSAGE)}
              </div>
            );
          })}
          <div>
            <Field label="Comp-off expires after (days)" hint="A day worked on an off day can be taken as time off until then. Credits already approved keep their date.">
              {box('expiryDays', String(COMP_OFF_DEFAULT))}
            </Field>
            {rangeShown && parseExpiryDays(texts.expiryDays) === null && problem(`Between 1 and ${COMP_OFF_MAX} days`)}
          </div>
          <div>
            <Field
              label="Minimum therapists in (per day)"
              hint="The leave calendar warns when approving leave would leave fewer therapists than this. Leave blank for no warning."
            >
              {box('minTherapists')}
            </Field>
            {rangeShown && parseMinTherapists(texts.minTherapists) === 'bad' && problem(`Between 1 and ${MIN_THERAPISTS_MAX}, or blank`)}
          </div>
        </div>
      </fieldset>
      {(dirty || saved || error !== null) && (
        <SectionSaveBar
          dirty={dirty}
          saved={saved}
          busy={busy}
          onSave={() => void save()}
          onCancel={() => {
            setEdits({});
            setRangeShown(false);
            setError(null);
          }}
          error={error}
        />
      )}
    </SectionCard>
  );
}
