import { askConfirm } from '@/lib/notify';
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { repos, bookingService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { departmentHours } from '@/domain/departmentHours';
import { toLocalDateStr } from '@/domain/schedule';
import { appointmentsOutsideHours } from '@/features/schedule/hoursConflicts';
import { staffTemplateUsageNames } from '@/domain/clinicStaff';
import { useSupportStaff } from './useSupportStaff';
import { BarAxis, DayBar, dayRange } from './DayBars';
import { dayTone, shiftLook, type ShiftLook } from './WeekStrip';
import { dayMinutes, daySpans, isClosed, type Span, type WeekContext } from './shiftWeek';
import { Field, SectionCard, SheetDialog, btnPrimary, btnSecondary, inputCls, pillAccent, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { nameCheck, nameCheckBlocks } from '@/domain/nameCheck';
import { toFriendlyMessage } from '@/lib/errors';
import { WEEKDAY_ORDER, clinicSessionsOn, formatRange12h, formatShiftSummary, hoursAfterTypeEdit, templateUsage } from './shiftUtils';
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
} from './shiftDraft';
import type { Clinic, ShiftTemplate, TherapistShiftAssignment } from '@/domain/types';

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
          assignments={assignments ?? []}
          nameOf={(id) => therapistMap.get(id) ?? 'Staff'}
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

/** "Add a shift type" / "Edit shift type": name (checked as you type), the times, shown or hidden, delete. */
function TypeSheet({
  mode,
  all,
  clinic,
  assignments,
  nameOf,
  usedBy,
  onClose,
}: {
  mode: Sheet;
  all: ShiftTemplate[];
  clinic: Clinic;
  assignments: TherapistShiftAssignment[];
  /** A therapist's name, for the warning about their bookings. */
  nameOf: (therapistId: string) => string;
  usedBy: string[];
  onClose: () => void;
}) {
  const editing = mode.kind === 'edit' ? mode.template : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [draft, setDraft] = useState<ShiftDraft>(() => (editing ? draftFromTemplate(editing) : DEFAULT_SHIFT_DRAFT));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = nameCheck(name, all.map((t) => ({ id: t.id, name: t.name, active: t.active })), { selfId: editing?.id });
  const problem = draftProblem(name, draft);
  const canSave = !saving && problem === null && !nameCheckBlocks(check);

  async function run(work: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (err) {
      setError(toFriendlyMessage(err));
      setSaving(false);
    }
  }

  /** New times move everyone on this type at once: how many of their bookings would fall outside, and whose. */
  async function bookingsOutside(): Promise<{ count: number; names: string[] }> {
    if (!editing) return { count: 0, names: [] };
    const fields = fieldsFromDraft(draft);
    const same =
      fields.startMinute === editing.startMinute &&
      fields.endMinute === editing.endMinute &&
      fields.breakDurationMinutes === editing.breakDurationMinutes &&
      fields.defaultBreakStartMinute === editing.defaultBreakStartMinute;
    const ids = templateUsage(editing.id, assignments);
    if (same || ids.length === 0) return { count: 0, names: [] };
    const appointments = await repos.appointments.listByClinic(clinic.id);
    let count = 0;
    const names: string[] = [];
    for (const therapistId of ids) {
      const n = appointmentsOutsideHours({
        appointments,
        therapistId,
        hours: hoursAfterTypeEdit({ therapistId, approved: assignments, templates: all, edited: { id: editing.id, ...fields } }),
        clinicHours: departmentHours(clinic, 'clinic').clinicHours,
        slotMinutes: clinic.slotDurationMinutes || 30,
        todayIso: toLocalDateStr(new Date()),
      }).length;
      if (n > 0) names.push(nameOf(therapistId));
      count += n;
    }
    return { count, names };
  }

  /** Warns first when new times leave bookings outside. True = go ahead. */
  async function bookingsOk(): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const { count, names } = await bookingsOutside();
      if (count === 0) return true;
      const ok = await askConfirm({
        title: 'Save these times anyway?',
        message: `${count} upcoming appointment${count === 1 ? '' : 's'} with ${names.join(', ')} would fall outside the new times. ${count === 1 ? 'It stays' : 'They stay'} booked; you can move ${count === 1 ? 'it' : 'them'} on the Schedule.`,
        confirmLabel: 'Save anyway',
      });
      if (!ok) setSaving(false);
      return ok;
    } catch (err) {
      setError(toFriendlyMessage(err));
      setSaving(false);
      return false;
    }
  }

  async function save() {
    if (editing && !(await bookingsOk())) return;
    await run(async () => {
      const fields = fieldsFromDraft(draft);
      if (editing) {
        await bookingService.updateShiftTemplate({ templateId: editing.id, name: name.trim(), ...fields, active: editing.active });
      } else {
        await bookingService.createShiftTemplate({ clinicId: clinic.id, name: name.trim(), ...fields });
      }
    });
  }

  const setShown = (active: boolean) =>
    run(async () => {
      if (!editing) return;
      await bookingService.updateShiftTemplate({
        templateId: editing.id,
        name: editing.name,
        startMinute: editing.startMinute,
        endMinute: editing.endMinute,
        breakDurationMinutes: editing.breakDurationMinutes,
        defaultBreakStartMinute: editing.defaultBreakStartMinute,
        active,
      });
    });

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

  return (
    <SheetDialog
      open
      title={editing ? 'Edit shift type' : 'Add a shift type'}
      onClose={onClose}
      busy={saving}
      error={error}
      footer={
        <div className="flex items-center justify-between gap-2">
          {editing ? (
            <button
              type="button"
              className={pillSmNeutral}
              disabled={saving}
              onClick={() => void setShown(!editing.active)}
            >
              {editing.active ? 'Make inactive' : 'Make active'}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className={btnSecondary} disabled={saving} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={btnPrimary} disabled={!canSave} onClick={() => void save()}>
              {saving ? 'Saving…' : editing ? 'Save' : 'Add'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {editing && usedBy.length > 0 && (
          <p className="rounded-xl border border-[var(--amber)] bg-[var(--amber-light)]/40 p-2.5 text-xs text-[var(--ink)]">
            {usedBy.join(', ')} {usedBy.length === 1 ? 'is' : 'are'} on this shift. Changing the times changes their hours straight away.
          </p>
        )}
        <Field label="Name">
          <input className={inputCls} value={name} placeholder="e.g. Morning, Evening" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          <NameCheckNote
            result={check}
            hiddenText="is inactive"
            restoreLabel={editing ? undefined : 'Make it active again'}
            onRestore={
              editing
                ? undefined
                : (match) =>
                    void run(async () => {
                      await bookingService.updateShiftTemplate({
                        templateId: match.id,
                        name: match.name,
                        ...(() => {
                          const t = all.find((x) => x.id === match.id)!;
                          return {
                            startMinute: t.startMinute,
                            endMinute: t.endMinute,
                            breakDurationMinutes: t.breakDurationMinutes,
                            defaultBreakStartMinute: t.defaultBreakStartMinute,
                          };
                        })(),
                        active: true,
                      });
                    })
            }
            onUse={setName}
          />
        </Field>
        <ShiftTimesEditor draft={draft} onChange={setDraft} />
        {problem && name.trim() !== '' && <p className="text-xs text-[var(--rust)]">{problem}</p>}
        {editing?.active && (
          <p className="text-xs text-[var(--muted)]">
            Making it inactive takes it off the list for new assignments. Anyone on it keeps their hours until you change them.
          </p>
        )}
        {editing && (
          <div className="border-t border-[var(--border)] pt-3">
            <button
              type="button"
              className={pillSmDanger}
              disabled={saving}
              onClick={() => void remove()}
            >
              Delete this shift type
            </button>
          </div>
        )}
      </div>
    </SheetDialog>
  );
}
