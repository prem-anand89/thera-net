import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { bookingService, clinicStaffService, repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { SheetDialog, btnPrimary, linkChip, btnSecondary } from '@/components/ui';
import { clinicToday } from '@/domain/clinicRegion';
import { departmentHours } from '@/domain/departmentHours';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { staffWorkingOn, therapistWorkingOn } from '@/domain/leave';
import type { HoursChange } from '@/features/leave/leaveRecountCheck';
import { useLeaveRecountPrompt } from '@/features/leave/useLeaveRecountPrompt';
import { toFriendlyMessage } from '@/lib/errors';
import type { Appointment, Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';
import { hoursHistoryService, type HoursStart } from '@/services/hoursHistoryService';
import { HoursStartField, hoursStartOk, saveHoursStart, useAsksHoursStart } from './HoursStartField';
import { WeekEditor, type Picked } from './WeekEditor';
import { shiftLook } from './WeekStrip';
import { bookingsLeftOutside, bookingsText } from './weekImpact';
import { WEEKDAY_ORDER, formatDayRanges, formatRange12h } from './shiftUtils';
import {
  changeLines,
  lunchFits,
  lunchesOf,
  onlyNamedByTimes,
  planTherapistSave,
  sameWeek,
  valueText,
  weekHours,
  weekOfStaff,
  weekOfTherapist,
  weekToHours,
  weekToStaffSchedule,
  type Lunches,
  type Week,
  type WeekContext,
} from './shiftWeek';

/**
 * The one sheet for changing the usual week: a therapist (`therapistId`), a support-staff member (`staffId`, with `staff`),
 * or several people at once (neither). Pick a shift, tap the days; it says what changes, and how many booked patients fall
 * outside, before Save. Opened from Team › Shifts, a person's page, Staff and Schedule. After saving, leave the new hours
 * no longer match is offered for a recount (`useLeaveRecountPrompt`). With attendance on it also asks from which day the new
 * hours count (`HoursStartField`).
 */
export function ShiftSheet({
  open,
  onClose,
  therapistId,
  staffId = null,
  staff = [],
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  therapistId: string | null;
  staffId?: string | null;
  /** Support staff who can be picked or changed here. */
  staff?: ClinicStaff[];
  onSaved?: () => void;
}) {
  const clinic = useClinic();
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinic.id), [clinic.id]);
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);

  if (!open) return null;
  // Without the bookings, saving would skip the warning about them.
  if (!therapists || !templates || !assignments || !appointments) {
    return (
      <SheetDialog open title="Shifts" onClose={onClose} footer={null}>
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      </SheetDialog>
    );
  }
  return (
    <ShiftSheetForm
      key={therapistId ?? staffId ?? 'several'}
      clinic={clinic}
      onlyKey={therapistId ? `t:${therapistId}` : staffId ? `s:${staffId}` : null}
      therapists={therapists}
      staff={staff}
      templates={templates}
      assignments={assignments}
      appointments={appointments}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

interface Person {
  key: string;
  name: string;
  color: string | null;
  therapist: Therapist | null;
  staff: ClinicStaff | null;
  week: Week;
  lunches: Lunches;
}

function ShiftSheetForm({
  clinic,
  onlyKey,
  therapists,
  staff,
  templates,
  assignments,
  appointments,
  onClose,
  onSaved,
}: {
  clinic: Clinic;
  /** The one person being changed, or null for several. */
  onlyKey: string | null;
  therapists: Therapist[];
  staff: ClinicStaff[];
  templates: ShiftTemplate[];
  assignments: TherapistShiftAssignment[];
  appointments: Appointment[];
  onClose: () => void;
  onSaved?: () => void;
}) {
  const ctx = useMemo<WeekContext>(() => ({ templates, clinic }), [templates, clinic]);
  const look = useMemo(() => shiftLook(templates), [templates]);
  const approved = useMemo(() => assignments.filter((a) => a.status === 'approved'), [assignments]);
  const people = useMemo<Person[]>(
    () => [
      ...therapists.map((t) => ({ key: `t:${t.id}`, name: t.name, color: t.color ?? null, therapist: t, staff: null, week: weekOfTherapist(t, approved, ctx), lunches: lunchesOf(t.id, approved) })),
      ...staff.map((s) => ({ key: `s:${s.id}`, name: s.name, color: null, therapist: null, staff: s, week: weekOfStaff(s.shiftSchedule, ctx), lunches: {} })),
    ],
    [therapists, staff, approved, ctx]
  );
  // Any roster row, active or not, can be changed on its own; the list for several shows active people only.
  const person = onlyKey ? people.find((p) => p.key === onlyKey) ?? null : null;
  const pickable = people.filter((p) => (p.therapist ? p.therapist.active !== false : p.staff!.active && !p.staff!.deleted));

  const [who, setWho] = useState<string[]>([]);
  const [picked, setPicked] = useState<Picked>({});
  /** Lunches moved here; a type not in it keeps each person's own. */
  const [moved, setMoved] = useState<Lunches>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Asked to make a week saved before mixed weeks followed their shift types follow them. */
  const [follow, setFollow] = useState(false);
  const recount = useLeaveRecountPrompt();
  const { isAdmin } = usePermissions();
  const { session } = useSession();
  const asksStart = useAsksHoursStart();
  const today = clinicToday(clinic);
  const [from, setFrom] = useState(today);
  /** Hours saved whose start date did not get through: Save sends just that again. */
  const [startLeft, setStartLeft] = useState<HoursStart[]>([]);
  /** Only the start day of the hours as they are is being put right. */
  const [startOnly, setStartOnly] = useState(false);
  // Everyone saved so far: a retry after a part failure still offers the recount for those saved the first time.
  const saved = useRef<HoursChange[]>([]);

  const chosen = useMemo(() => (onlyKey ? people.filter((p) => p.key === onlyKey) : people.filter((p) => who.includes(p.key))), [people, onlyKey, who]);
  const withStaff = chosen.some((p) => p.staff);
  const several = onlyKey === null;

  const changes = useMemo(
    () =>
      chosen.map((p) => {
        const week = { ...p.week, ...picked } as Week;
        const lunches = p.therapist ? { ...p.lunches, ...moved } : {};
        const plan = p.therapist ? planTherapistSave({ therapistId: p.therapist.id, before: p.week, after: week, lunches, approved, ctx, follow: follow && onlyNamedByTimes(p.therapist.id, p.week, approved) }) : null;
        const outside = p.therapist
          ? bookingsLeftOutside({
              therapistId: p.therapist.id,
              before: weekToHours(p.week, ctx, p.lunches),
              after: weekToHours(week, ctx, lunches),
              appointments,
              clinic,
            }).length
          : 0;
        return { person: p, week, lunches, plan, outside, changed: plan ? plan.kind !== 'none' : !sameWeek(p.week, week) };
      }),
    [chosen, picked, moved, follow, approved, ctx, appointments, clinic]
  );
  const toSave = changes.filter((c) => c.changed);
  const outside = toSave.reduce((n, c) => n + c.outside, 0);
  const waiting = toSave.filter((c) => c.person.therapist && assignments.some((a) => a.status === 'pending' && a.therapistId === c.person.therapist!.id)).map((c) => c.person.name);
  const badLunch = Object.entries(moved).some(([id, at]) => at !== null && templates.some((t) => t.id === id && !lunchFits(t, at)));
  // A manager's own past days are an admin's to change, as with fixing times.
  const isOwn = (p: Person) => !isAdmin && Boolean(session?.user?.id) && (p.therapist ?? p.staff)?.userId === session?.user?.id;
  const canStartOnly = asksStart && person !== null && !isOwn(person) && toSave.length === 0 && startLeft.length === 0;
  const moving = canStartOnly && startOnly;
  const canStart = moving || (asksStart && (startLeft.length > 0 || toSave.some((c) => !isOwn(c.person))));
  const startOk = !canStart || hoursStartOk(from, today);
  const canSave = !saving && (toSave.length > 0 || startLeft.length > 0 || moving) && !badLunch && startOk;

  const lines = person
    ? changes[0].changed
      ? changeLines({ week: person.week, lunches: person.lunches }, { week: changes[0].week, lunches: changes[0].lunches }, ctx)
      : []
    : severalLines(picked, ctx, moved, templates);

  /** This person with the hours being saved, for the leave check afterwards. */
  function hoursChange(c: (typeof changes)[number]): HoursChange {
    const opHours = departmentHours(clinic, 'clinic').clinicHours;
    if (c.person.staff) {
      const schedule = weekToStaffSchedule(c.week);
      return { key: c.person.key, name: c.person.name, userId: c.person.staff.userId, careLocations: null, workingOn: (date) => staffWorkingOn(schedule, templates, date, opHours) };
    }
    const t = c.person.therapist!;
    const hours = weekToHours(c.week, ctx, c.lunches);
    return { key: c.person.key, name: t.name, userId: t.userId ?? null, careLocations: t.careLocations, workingOn: (date) => therapistWorkingOn(hours, date, opHours) };
  }

  /** Saves one person; `onStep` after each call that reached the server, so a failure can say that part of it is in. */
  async function saveOne(c: (typeof changes)[number], onStep: () => void) {
    if (c.person.staff) return clinicStaffService.updateShifts(c.person.staff.id, weekToStaffSchedule(c.week));
    const id = c.person.therapist!.id;
    if (c.plan?.kind === 'clinic') await bookingService.assignCustomHours(id, null);
    else if (c.plan?.kind === 'custom') await bookingService.assignCustomHours(id, c.plan.hours, c.plan.dayShifts);
    else if (c.plan?.kind === 'shifts') {
      for (const call of c.plan.calls) {
        await bookingService.assignShift({ therapistId: id, ...call });
        onStep();
      }
    }
  }

  const startOf = (p: Person): HoursStart => (p.therapist ? { kind: 'therapist', id: p.therapist.id } : { kind: 'staff', id: p.staff!.id });

  /** The hours stay as they are; only the day they count from moves. */
  async function moveStart(p: Person) {
    try {
      if (await hoursHistoryService.setStart(clinic.id, [startOf(p)], from)) return onClose();
      setError(`No earlier hours are kept for ${p.name}, so there is no start day to change.`);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
    setSaving(false);
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    if (moving && person) return moveStart(person);
    const failed: string[] = [];
    let lastError = '';
    let inPart = 0;
    const started = [...startLeft];
    for (const c of toSave) {
      let steps = 0;
      try {
        await saveOne(c, () => (steps += 1));
        saved.current.push(hoursChange(c));
        if (canStart && !isOwn(c.person)) started.push(startOf(c.person));
      } catch (e) {
        failed.push(c.person.key);
        lastError = toFriendlyMessage(e);
        if (steps > 0) inPart += 1;
      }
    }
    const startError = await saveHoursStart(clinic, started, from);
    setStartLeft(startError ? started : []);
    if (toSave.some((c) => c.person.therapist)) await bookingService.readBack();
    if (failed.length === 0 && !startError) {
      await recount.offer(saved.current, () => {
        onSaved?.();
        onClose();
      });
      return;
    }
    setSaving(false);
    if (failed.length === 0) {
      setError(startError);
      return;
    }
    if (several) setWho(failed);
    // The picked days stay picked, so what is left shows under "What changes" and Save sends just that.
    const said = failed.length === 1 ? `Not saved: ${lastError}` : `Not saved for ${failed.length} people. Try again.`;
    setError([inPart > 0 ? `Only part of this was saved. Check the week, then save again. ${lastError}` : said, startError].filter(Boolean).join(' '));
  }

  if (recount.dialog) return recount.dialog;
  if (onlyKey && !person) return null;
  const verb = outside > 0 ? 'Save anyway' : 'Save';
  return (
    <SheetDialog
      open
      title={person ? `Shifts · ${person.name}` : 'Set shifts for several'}
      headerAction={person ? <span className="shrink-0 text-label text-[var(--muted)]">{weekHours(changes[0].week, ctx)}h a week</span> : undefined}
      onClose={onClose}
      busy={saving}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={!canSave} onClick={() => void save()}>
            {saving ? 'Saving…' : several && toSave.length > 0 ? `${verb} for ${toSave.length}` : verb}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {several && (
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-label font-medium text-[var(--muted)]">Who</legend>
            <div className="flex flex-wrap gap-1.5">
              {pickable.map((p) => {
                const on = who.includes(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={on}
                    disabled={saving}
                    onClick={() => setWho((cur) => (on ? cur.filter((k) => k !== p.key) : [...cur, p.key]))}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm ${
                      on ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                    }`}
                  >
                    <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: p.color ?? (p.staff ? 'var(--muted)' : 'var(--teal)') }} />
                    {p.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        <WeekEditor
          base={person?.week ?? null}
          picked={picked}
          onPicked={setPicked}
          lunches={{ ...(person?.lunches ?? {}), ...moved }}
          onLunches={person?.staff ? undefined : (next) => setMoved(next)}
          ctx={ctx}
          look={look}
          allowBreaks={!person?.staff}
          disabled={saving}
        />

        {lines.length > 0 && (
          <div className="rounded-xl bg-[var(--paper)] p-3" data-testid="what-changes">
            <p className="text-label font-semibold text-[var(--ink)]">What changes</p>
            <ul className="mt-1 space-y-0.5 text-sm text-[var(--ink)]">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}
        {canStart && <HoursStartField value={from} onChange={setFrom} disabled={saving} />}
        {canStartOnly && !startOnly && (
          <button type="button" className={linkChip} disabled={saving} onClick={() => setStartOnly(true)}>
            Change the day these hours count from
          </button>
        )}
        {asksStart && toSave.some((c) => isOwn(c.person)) && <Note>Your own new hours count from today in attendance. An admin can set an earlier day.</Note>}
        {badLunch && <Note>A lunch time you typed doesn&apos;t fit its shift. Change it before saving.</Note>}
        {several && withStaff && WEEKDAY_ORDER.some((d) => picked[d]?.kind === 'custom' && (picked[d] as { spans: unknown[] }).spans.length > 1) && (
          <Note>Support staff have no break in Custom times, so theirs run from the start to the end.</Note>
        )}
        {person?.therapist && onlyNamedByTimes(person.therapist.id, person.week, approved) && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]" data-testid="not-following">
            {follow || toSave.length > 0 ? (
              'Once saved, the shift days here follow their shift type.'
            ) : (
              <>
                <span>If a shift type gets new times, the days here won&apos;t change with it.</span>
                <button type="button" className={linkChip} disabled={saving} onClick={() => setFollow(true)}>
                  Make them follow
                </button>
              </>
            )}
          </p>
        )}
        {waiting.length > 0 && <Note>{several ? `${waiting.join(', ')} asked for a change that is still waiting.` : 'A change they asked for is still waiting.'} Saving closes it.</Note>}
        {outside > 0 && (
          <p role="status" className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="outside-note">
            {bookingsText(outside)}
          </p>
        )}
      </div>
    </SheetDialog>
  );
}

function Note({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <p className="rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]" data-testid={testId}>
      {children}
    </p>
  );
}

/** For several people there is no one "before", so just what each day becomes: "Mon–Fri: Evening 12:30–9". */
function severalLines(picked: Picked, ctx: WeekContext, lunches: Lunches, templates: readonly ShiftTemplate[]): string[] {
  const groups = new Map<string, number[]>();
  for (const d of WEEKDAY_ORDER) {
    const v = picked[d];
    if (!v) continue;
    const text = valueText(v, d, ctx, lunches);
    groups.set(text, [...(groups.get(text) ?? []), d]);
  }
  // A lunch moved without tapping a day still moves for everyone picked who is on that shift.
  const moves = Object.entries(lunches).flatMap(([id, at]) => {
    const t = templates.find((x) => x.id === id);
    return t && at !== null && lunchFits(t, at) ? [`Lunch on ${t.name}: ${formatRange12h(at, at + t.breakDurationMinutes)}`] : [];
  });
  return [...[...groups].map(([text, days]) => `${formatDayRanges(days)}: ${text}`), ...moves];
}
