import { askConfirm } from '@/lib/notify';
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { repos, bookingService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { staffTemplateUsageNames } from '@/domain/clinicStaff';
import { useSupportStaff } from './useSupportStaff';
import { BarAxis, DayBar, dayRange } from './DayBars';
import { dayTone, shiftLook, type ShiftLook } from './WeekStrip';
import { dayMinutes, daySpans, isClosed, onlyNamedByTimes, sameValue, spansText, weekOfTherapist, type Span, type WeekContext } from './shiftWeek';
import { bookingsLeftOutside, bookingsText } from './weekImpact';
import { SectionCard, SheetDialog, btnPrimary, btnSecondary, inputCls, pillAccent, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { nameCheck, nameCheckBlocks } from '@/domain/nameCheck';
import { toFriendlyMessage } from '@/lib/errors';
import { WEEKDAY_ORDER, clinicSessionsOn, formatRange12h, formatShiftSummary, hoursAfterTypeEdit, templateUsage } from './shiftUtils';
import type { HoursStart } from '@/services/hoursHistoryService';
import { clinicToday } from '@/domain/clinicRegion';
import { HoursStartField, hoursStartOk, saveHoursStart, useAsksHoursStart } from './HoursStartField';
import { ShiftTimesEditor } from './ShiftTimesEditor';
import { HiddenItemsFooter, NameCheckNote } from './catalogShared';
import {
  DEFAULT_SHIFT_DRAFT,
  STARTER_SHIFTS,
  draftFromTemplate,
  draftProblem,
  fieldsFromDraft,
  formatDuration,
  type ShiftDraft,
  type ShiftFields,
} from './shiftDraft';
import type { Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';

/** "8:00 AM – 4:30 PM · 30-min break", or "Morning: … & Evening: …" for a split. */
function describeStarter(shift: (typeof STARTER_SHIFTS)[number]): string {
  const info = formatShiftSummary({ ...shift.fields, id: '', clinicId: '', name: shift.name, active: true, updatedAt: '' });
  return info.isSplit && info.splitDetails
    ? info.splitDetails
    : `${formatRange12h(shift.fields.startMinute, shift.fields.endMinute)} · ${shift.fields.breakDurationMinutes}-min break`;
}

function timesLine(template: ShiftTemplate): string {
  const info = formatShiftSummary(template);
  if (info.isSplit && info.splitDetails) return info.splitDetails;
  const range = formatRange12h(template.startMinute, template.endMinute);
  return template.breakDurationMinutes > 0 ? `${range} · ${template.breakDurationMinutes}-min break` : range;
}

type Sheet = { kind: 'add' } | { kind: 'edit'; template: ShiftTemplate };

/**
 * "Shift types": the reusable shifts a clinic assigns to people (Morning, Evening, Split…). One list card, a row per
 * type drawn against the clinic's day, so gaps and overlaps show, with its times and who uses it; "+ Add" and a tap on a
 * row open the same sheet. Hidden types sit in a footer.
 */
export function ShiftTemplatesSection() {
  const clinic = useClinic();
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinic.id), [clinic.id]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const entitlements = useEntitlements(clinic.id);
  const canReadSupportStaff = Boolean(clinic.hrEnabled) && entitlements.can('hr');
  const { staff } = useSupportStaff(clinic.id, canReadSupportStaff);

  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [starterBusy, setStarterBusy] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);
  // Shifts only help a clinic with a team to roster; a one-therapist plan is not offered the starter set.
  const oneLogin = entitlements.enforcementEnabled && !entitlements.loading && entitlements.maxTherapists !== null && entitlements.maxTherapists <= 1;

  async function addStarterShifts() {
    setStarterBusy(true);
    setStarterError(null);
    try {
      for (const shift of STARTER_SHIFTS) {
        await bookingService.createShiftTemplate({ clinicId: clinic.id, name: shift.name, ...shift.fields });
      }
    } catch (err) {
      setStarterError(toFriendlyMessage(err));
    } finally {
      setStarterBusy(false);
    }
  }

  const therapistMap = useMemo(() => new Map((therapists ?? []).map((t) => [t.id, t.name])), [therapists]);
  const all = useMemo(() => templates ?? [], [templates]);
  const shown = useMemo(() => all.filter((t) => t.active), [all]);
  const hidden = useMemo(() => all.filter((t) => !t.active), [all]);
  const ctx = useMemo<WeekContext>(() => ({ templates: all, clinic }), [all, clinic]);
  const look = useMemo(() => shiftLook(all), [all]);
  const range = useMemo(() => dayRange(all.map((t) => [t.startMinute, t.endMinute] as Span), clinic), [all, clinic]);
  const usedBy = (id: string) => [
    ...templateUsage(id, assignments ?? []).map((tid) => therapistMap.get(tid) ?? 'Staff'),
    ...staffTemplateUsageNames(id, staff ?? []),
  ];

  // A one-therapist clinic with no shift types doesn't need the card: their hours are set on their own card.
  const soloWithoutTypes = (therapists ?? []).filter((t) => t.active !== false).length === 1 && all.length === 0;
  if (soloWithoutTypes && !sheet) return null;

  return (
    <div data-testid="shift-templates-section">
      <SectionCard
        id="settings-card-team-shift-types"
        title="Shift types"
        plain
        action={
          <button type="button" className={pillAccent} onClick={() => setSheet({ kind: 'add' })}>
            + Add
          </button>
        }
      >
        <p className="mb-3 text-xs text-[var(--muted)]">
          Reusable shifts you give to your team, like Morning or Evening. Change a type and everyone on it follows.
          {shown.length > 0 && ' The darker part of a bar is when the clinic is closed.'}
        </p>

        {shown.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] p-5 text-center text-xs text-[var(--muted)]">
            {hidden.length > 0 ? 'No active shift types. Turn one back on under Inactive, or add one with "+ Add".' : 'No shift types yet. Add the first one with "+ Add".'}
            {!oneLogin && all.length === 0 && (
              <div className="mt-3 space-y-2">
                <p>Or start from three common shifts you can change afterwards:</p>
                <ul className="mx-auto w-fit text-left">
                  {STARTER_SHIFTS.map((shift) => (
                    <li key={shift.name}>
                      <strong className="text-[var(--ink)]">{shift.name}</strong> · {describeStarter(shift)}
                    </li>
                  ))}
                </ul>
                <button type="button" className={btnSecondary} disabled={starterBusy} onClick={() => void addStarterShifts()}>
                  {starterBusy ? 'Adding…' : 'Add suggested shifts'}
                </button>
                {starterError && <p role="alert" className="text-[var(--rust)]">{starterError}</p>}
              </div>
            )}
          </div>
        ) : (
          <div>
            <BarAxis range={range} />
            {shown.map((t) => (
              <TypeRow key={t.id} template={t} ctx={ctx} look={look} range={range} usedBy={usedBy(t.id)} onOpen={() => setSheet({ kind: 'edit', template: t })} />
            ))}
          </div>
        )}

        <HiddenItemsFooter label="Inactive" count={hidden.length} open={hiddenOpen} onToggle={() => setHiddenOpen((v) => !v)}>
          {hidden.map((t) => (
            <TypeRow key={t.id} template={t} ctx={ctx} look={look} range={range} usedBy={usedBy(t.id)} dim onOpen={() => setSheet({ kind: 'edit', template: t })} />
          ))}
        </HiddenItemsFooter>
      </SectionCard>

      {sheet && (
        <TypeSheet
          key={sheet.kind === 'edit' ? sheet.template.id : 'add'}
          mode={sheet}
          all={all}
          clinic={clinic}
          range={range}
          look={look}
          assignments={assignments ?? []}
          therapists={therapists ?? []}
          usedBy={sheet.kind === 'edit' ? usedBy(sheet.template.id) : []}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

function TypeRow({ template, ctx, look, range, usedBy, dim = false, onOpen }: { template: ShiftTemplate; ctx: WeekContext; look: ShiftLook; range: Span; usedBy: string[]; dim?: boolean; onOpen: () => void }) {
  const value = { kind: 'shift', templateId: template.id } as const;
  const day = WEEKDAY_ORDER.find((d) => !isClosed(d, ctx.clinic)) ?? 1;
  return (
    <button
      type="button"
      aria-label={`Edit ${template.name}`}
      onClick={onOpen}
      className={`block w-full border-t border-[var(--border)] py-3 text-left first:border-t-0 hover:bg-[var(--paper)] active:bg-[var(--paper)] ${dim ? 'opacity-60' : ''}`}
    >
      <span className="mb-1.5 flex items-center gap-2">
        <span aria-hidden className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded border px-1 text-xs font-semibold ${dayTone(value, day, ctx, look)}`}>
          {look.codeOf(template.id)}
        </span>
        <span className="min-w-0 flex-1 break-words text-sm font-medium text-[var(--ink)]">{template.name}</span>
        <span className="shrink-0 text-xs text-[var(--muted)]">{formatDuration(dayMinutes(value, day, ctx))} a day</span>
        <span aria-hidden="true" className="shrink-0 text-lg leading-none text-[var(--muted)]">›</span>
      </span>
      <DayBar spans={daySpans(value, day, ctx)} range={range} open={clinicSessionsOn(ctx.clinic, day)} tone={dayTone(value, day, ctx, look)} label={template.name} />
      <span className="mt-1.5 block text-xs text-[var(--muted)]">{timesLine(template)}</span>
      <span className="block text-xs text-[var(--muted)]">{usedBy.length > 0 ? `Used by ${usedBy.join(', ')}` : 'Not used yet'}</span>
    </button>
  );
}

/**
 * "Add a shift type" / "Edit shift type", in the shift sheet's style: the shift drawn on the clinic's day as it is typed,
 * 1. name, 2. times, then what a change of times does to the people on it and their bookings.
 */
function TypeSheet({
  mode,
  all,
  clinic,
  range,
  look,
  assignments,
  therapists,
  usedBy,
  onClose,
}: {
  mode: Sheet;
  all: ShiftTemplate[];
  clinic: Clinic;
  range: Span;
  look: ShiftLook;
  assignments: TherapistShiftAssignment[];
  therapists: Therapist[];
  usedBy: string[];
  onClose: () => void;
}) {
  const editing = mode.kind === 'edit' ? mode.template : null;
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const [name, setName] = useState(editing?.name ?? '');
  const [draft, setDraft] = useState<ShiftDraft>(() => (editing ? draftFromTemplate(editing) : DEFAULT_SHIFT_DRAFT));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asksStart = useAsksHoursStart();
  const today = clinicToday(clinic);
  const [from, setFrom] = useState(today);
  /** The new times are saved but their start date did not get through: Save sends just that again. */
  const [startLeft, setStartLeft] = useState(false);

  const check = nameCheck(name, all.map((t) => ({ id: t.id, name: t.name, active: t.active })), { selfId: editing?.id });
  const problem = draftProblem(name, draft);
  // The times by themselves: a missing name is no reason to hide the picture.
  const timesProblem = draftProblem('x', draft);
  const fields = fieldsFromDraft(draft);
  const timesChanged =
    editing !== null &&
    (fields.startMinute !== editing.startMinute ||
      fields.endMinute !== editing.endMinute ||
      fields.breakDurationMinutes !== editing.breakDurationMinutes ||
      fields.defaultBreakStartMinute !== editing.defaultBreakStartMinute);
  const changed = editing === null || timesChanged || name.trim() !== editing.name;

  const day = WEEKDAY_ORDER.find((d) => !isClosed(d, clinic)) ?? 1;
  const shape = (f: ShiftFields): Span[] => daySpans({ kind: 'shift', templateId: 'x' }, day, { clinic, templates: [{ ...f, id: 'x', clinicId: clinic.id, name: '', active: true, updatedAt: '' }] });
  const spans = timesProblem ? [] : shape(fields);
  const barRange: Span = [Math.min(range[0], fields.startMinute), Math.max(range[1], fields.endMinute)];

  /** New times move everyone on this type at once: how many of their bookings would fall outside, and whose. */
  const outside = useMemo(() => {
    if (!editing || !timesChanged || timesProblem) return { count: 0, names: [] as string[] };
    let count = 0;
    const names: string[] = [];
    for (const therapistId of templateUsage(editing.id, assignments)) {
      const therapist = therapists.find((t) => t.id === therapistId);
      const n = bookingsLeftOutside({
        therapistId,
        before: therapist?.workingHours ?? null,
        after: hoursAfterTypeEdit({ therapistId, approved: assignments, templates: all, edited: { id: editing.id, ...fieldsFromDraft(draft) } }),
        appointments: appointments ?? [],
        clinic,
      }).length;
      if (n > 0) names.push(therapist?.name ?? 'Staff');
      count += n;
    }
    return { count, names };
  }, [editing, timesChanged, timesProblem, assignments, appointments, all, draft, clinic, therapists]);

  // A mixed week saved before the app remembered its shift days is only times, so new times here do not reach it.
  const notFollowing = useMemo(() => {
    if (!editing) return [];
    const approved = assignments.filter((a) => a.status === 'approved');
    const ctx = { templates: all, clinic };
    return therapists
      .filter((t) => t.active !== false)
      .filter((t) => {
        const week = weekOfTherapist(t, approved, ctx);
        return onlyNamedByTimes(t.id, week, approved) && WEEKDAY_ORDER.some((d) => sameValue(week[d], { kind: 'shift', templateId: editing.id }));
      })
      .map((t) => t.name);
  }, [editing, therapists, assignments, all, clinic]);

  // Nobody on the type: there are no past days it could change.
  const canStart = asksStart && editing !== null && timesChanged && usedBy.length > 0;
  // Without the bookings, saving new times would skip the warning about them.
  const canSave = !saving && changed && problem === null && !nameCheckBlocks(check) && (!timesChanged || usedBy.length === 0 || appointments !== undefined) && (!canStart || hoursStartOk(from, today));

  /** `work` may answer with something to say, which keeps the sheet open. */
  async function run(work: () => Promise<string | null | void>) {
    setSaving(true);
    setError(null);
    try {
      const said = await work();
      await bookingService.readBack();
      if (said) {
        setError(said);
        setSaving(false);
        return;
      }
      onClose();
    } catch (err) {
      setError(toFriendlyMessage(err));
      setSaving(false);
    }
  }

  const save = () =>
    run(async () => {
      if (editing) {
        if (!startLeft) await bookingService.updateShiftTemplate({ templateId: editing.id, name: name.trim(), ...fields, active: editing.active });
        if (!canStart) return null;
        const item: HoursStart = { kind: 'shift', id: editing.id };
        const said = await saveHoursStart(clinic, [item], from);
        setStartLeft(said !== null);
        return said;
      }
      await bookingService.createShiftTemplate({ clinicId: clinic.id, name: name.trim(), ...fields });
    });

  /** Shown or hidden: only that changes, whatever is typed above. */
  const setShown = (t: ShiftTemplate, active: boolean) =>
    run(() =>
      bookingService.updateShiftTemplate({
        templateId: t.id,
        name: t.name,
        startMinute: t.startMinute,
        endMinute: t.endMinute,
        breakDurationMinutes: t.breakDurationMinutes,
        defaultBreakStartMinute: t.defaultBreakStartMinute,
        active,
      })
    );

  async function remove() {
    if (!editing) return;
    if (usedBy.length > 0) {
      setError(`Can't delete while ${usedBy.join(', ')} ${usedBy.length === 1 ? 'is' : 'are'} on it. Make it inactive instead, or move them to another shift first.`);
      return;
    }
    const ok = await askConfirm({
      title: 'Delete this shift type?',
      message: `Permanently delete "${editing.name}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await run(async () => {
      await bookingService.deleteShiftTemplate(editing.id);
      await db.shift_templates.update(editing.id, { removedAt: new Date().toISOString(), active: false });
    });
  }

  const tone = editing ? dayTone({ kind: 'shift', templateId: editing.id }, day, { templates: all, clinic }, look) : 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]';
  return (
    <SheetDialog
      open
      title={editing ? 'Edit shift type' : 'Add a shift type'}
      headerAction={timesProblem ? undefined : <span className="shrink-0 text-label text-[var(--muted)]">{formatDuration(spans.reduce((sum, [a, b]) => sum + b - a, 0))} a day</span>}
      onClose={onClose}
      busy={saving}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={!canSave} onClick={() => void save()}>
            {saving ? 'Saving…' : editing ? (outside.count > 0 ? 'Save anyway' : 'Save') : 'Add'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <BarAxis range={barRange} />
          <DayBar spans={spans} range={barRange} open={clinicSessionsOn(clinic, day)} tone={tone} label={name.trim() || 'New shift type'} />
          <p className="text-xs text-[var(--muted)]">The darker part is when the clinic is closed.</p>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-label font-medium text-[var(--muted)]">1. Name</legend>
          <input className={inputCls} aria-label="Name" value={name} placeholder="e.g. Morning, Evening" autoComplete="off" disabled={saving} onChange={(e) => {
            setName(e.target.value);
            setStartLeft(false);
          }} />
          <NameCheckNote
            result={check}
            hiddenText="is inactive"
            restoreLabel={editing ? undefined : 'Make it active again'}
            onRestore={editing ? undefined : (match) => void setShown(all.find((t) => t.id === match.id)!, true)}
            onUse={setName}
          />
        </fieldset>

        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-label font-medium text-[var(--muted)]">2. Times</legend>
          <ShiftTimesEditor
            draft={draft}
            onChange={(next) => {
              setDraft(next);
              setStartLeft(false);
            }}
          />
          {timesProblem && (
            <p role="alert" className="mt-2 text-xs text-[var(--rust)]">
              {timesProblem}
            </p>
          )}
        </fieldset>

        {editing && usedBy.length > 0 && !timesChanged && (
          <p className="text-xs text-[var(--muted)]">Used by {usedBy.join(', ')}. New times change their hours straight away.</p>
        )}
        {editing && usedBy.length > 0 && timesChanged && !timesProblem && (
          <div className="rounded-xl bg-[var(--paper)] p-3" data-testid="what-changes">
            <p className="text-label font-semibold text-[var(--ink)]">What changes</p>
            <p className="mt-1 text-sm text-[var(--ink)]">
              {usedBy.join(', ')}: {spansText(shape(editing))} to {spansText(spans)}, straight away
            </p>
          </div>
        )}
        {canStart && !timesProblem && <HoursStartField value={from} onChange={setFrom} disabled={saving} />}
        {timesChanged && notFollowing.length > 0 && (
          <p className="rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]" data-testid="not-following">
            {notFollowing.join(', ')} {notFollowing.length === 1 ? 'has' : 'have'} this shift in a week saved before mixed weeks followed shift types, so it keeps its own times. Open {notFollowing.length === 1 ? 'it' : 'them'} under Week to make {notFollowing.length === 1 ? 'it' : 'them'} follow.
          </p>
        )}
        {outside.count > 0 && (
          <p role="status" className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="outside-note">
            {outside.names.join(', ')}: {bookingsText(outside.count)}
          </p>
        )}

        {editing && (
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <p className="text-xs text-[var(--muted)]">
              {editing.active ? 'Inactive takes it off the list for new shifts. Anyone on it keeps their hours until you change them.' : 'This type is inactive, so nobody new can be put on it.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={pillSmNeutral} disabled={saving} onClick={() => void setShown(editing, !editing.active)}>
                {editing.active ? 'Make inactive' : 'Make active'}
              </button>
              <button type="button" className={pillSmDanger} disabled={saving} onClick={() => void remove()}>
                Delete this shift type
              </button>
            </div>
          </div>
        )}
      </div>
    </SheetDialog>
  );
}
