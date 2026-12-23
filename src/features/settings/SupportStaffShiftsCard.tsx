import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePermissions } from '@/app/usePermissions';
import { clinicStaffService } from '@/services';
import {
  staffRoleLabel,
  staffWeeklyHours,
  WEEKDAY_NUM_TO_STAFF_KEY,
  type ClinicStaff,
  type StaffDayShift,
  type StaffShiftSchedule,
} from '@/domain/clinicStaff';
import { departmentHours } from '@/domain/departmentHours';
import { staffWorkingOn } from '@/domain/leave';
import type { Clinic, ShiftTemplate } from '@/domain/types';
import { useLeaveRecountPrompt } from '@/features/leave/useLeaveRecountPrompt';
import {
  btnPrimary,
  btnSecondary,
  ErrorNote,
  InfoTip,
  inputCls,
  SectionCard,
  SheetDialog,
} from '@/components/ui';
import {
  formatRange12h,
  getTemplatePalette,
  WEEKDAY_META,
  WEEKDAY_ORDER,
} from './shiftUtils';
import { toFriendlyMessage } from '@/lib/errors';

function encodeDayShift(shift: StaffDayShift | undefined): string {
  if (!shift) return 'default';
  if (shift.kind === 'off') return 'off';
  if (shift.kind === 'template') return `template:${shift.templateId}`;
  return 'default';
}

function decodeDayShift(value: string): StaffDayShift | undefined {
  if (value === 'off') return { kind: 'off' };
  if (value.startsWith('template:')) {
    return { kind: 'template', templateId: value.slice('template:'.length) };
  }
  return undefined;
}

/**
 * Weekly shifts card for non-clinical support & front-desk staff (Clinic+ HR).
 * Lives directly below clinical `Weekly shifts` in Settings → Team → Working hours,
 * sharing the clinic's `Shift types` without affecting clinical chair coverage or booking.
 */
export function SupportStaffShiftsCard({
  templates,
  clinic,
  onlyStaffId,
}: {
  templates: ShiftTemplate[];
  clinic: Clinic;
  /** The person page shows just this staff member's week (and no list of everyone). */
  onlyStaffId?: string;
}) {
  const { canManageHr } = usePermissions();
  const [staff, setStaff] = useState<ClinicStaff[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ClinicStaff | null>(null);
  const [draft, setDraft] = useState<StaffShiftSchedule>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const recount = useLeaveRecountPrompt();

  const reload = useCallback(async () => {
    if (!canManageHr || !clinicStaffService?.list) return;
    setLoadError(null);
    try {
      const list = await clinicStaffService.list(clinic.id);
      setStaff(list);
    } catch (e) {
      setLoadError(toFriendlyMessage(e));
    }
  }, [canManageHr, clinic.id]);

  useEffect(() => {
    if (!canManageHr) return;
    void reload();
  }, [canManageHr, reload]);

  const activeTemplates = useMemo(() => templates.filter((t) => t.active), [templates]);
  const templateById = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const closedDays = useMemo(() => new Set(clinic.closedWeekdays ?? []), [clinic.closedWeekdays]);
  const activeStaff = useMemo(
    () => (staff ?? []).filter((s) => s.active && !s.deleted && (!onlyStaffId || s.id === onlyStaffId)),
    [staff, onlyStaffId]
  );

  if (!canManageHr) return null;
  if (staff !== null && activeStaff.length === 0 && !loadError) return null;

  function openEditor(s: ClinicStaff) {
    setEditing(s);
    setDraft({ ...(s.shiftSchedule ?? {}) });
    setSaveError(null);
  }

  function setWeekday(weekdayNum: number, encoded: string) {
    const key = WEEKDAY_NUM_TO_STAFF_KEY[weekdayNum];
    const parsed = decodeDayShift(encoded);
    setDraft((prev) => {
      const next = { ...prev };
      if (!parsed) delete next[key];
      else next[key] = parsed;
      return next;
    });
  }

  function applyToAllOpenDays(encoded: string) {
    const parsed = decodeDayShift(encoded);
    const next: StaffShiftSchedule = {};
    for (const dayNum of WEEKDAY_ORDER) {
      if (closedDays.has(dayNum)) continue;
      const key = WEEKDAY_NUM_TO_STAFF_KEY[dayNum];
      if (parsed) next[key] = parsed;
    }
    setDraft(next);
  }

  async function saveShifts() {
    if (!editing) return;
    setBusy(true);
    setSaveError(null);
    try {
      await clinicStaffService.updateShifts(editing.id, draft);
      const opHours = departmentHours(clinic, 'clinic').clinicHours;
      const change = {
        key: `s:${editing.id}`,
        name: editing.name,
        userId: editing.userId,
        careLocations: null,
        workingOn: (date: string) => staffWorkingOn(draft, templates, date, opHours),
      };
      setEditing(null);
      await reload();
      // Leave already asked for that the new shifts no longer match is offered for a recount.
      await recount.offer([change], () => undefined);
    } catch (e) {
      setSaveError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="settings-card-team-support-shifts"
      title={onlyStaffId ? 'Shifts' : 'Support & front-desk shifts'}
      badge={
        <InfoTip
          align="left"
          text="Weekly roster for non-treating staff (front desk, operations managers, housekeeping). Uses the same Shift types below without changing therapist chair coverage."
        />
      }
    >
      <ErrorNote message={loadError} />

      {staff === null && !loadError ? (
        <p className="py-3 text-xs text-[var(--muted)]">Loading…</p>
      ) : (
        <>
          {/* Tablet & up: matching Mon–Sun shift grid */}
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] tab:block">
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--paper)]">
                  <th className="sticky left-0 z-20 w-[24%] min-w-[150px] border-r border-[var(--border)] bg-[var(--paper)] px-3 py-2 font-semibold text-[var(--ink)]">
                    Staff member
                  </th>
                  {WEEKDAY_ORDER.map((day) => (
                    <th key={day} className="w-[9%] min-w-[50px] px-1 py-1.5 text-center font-semibold text-[var(--ink)]">
                      <div className="text-hint leading-tight">{WEEKDAY_META[day].short}</div>
                      {closedDays.has(day) && (
                        <div className="text-caption font-normal leading-tight text-[var(--muted)]">Closed</div>
                      )}
                    </th>
                  ))}
                  <th className="sticky right-0 z-20 w-[8%] min-w-[60px] border-l border-[var(--border)] bg-[var(--paper)] px-2.5 py-2 text-right font-semibold text-[var(--ink)]">
                    <div className="text-hint leading-tight">Total</div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {activeStaff.map((person) => {
                  const weekly = staffWeeklyHours(person.shiftSchedule, templates, clinic);
                  return (
                    <tr
                      key={person.id}
                      className="group cursor-pointer transition-colors hover:bg-[var(--paper)]/60"
                      onClick={() => openEditor(person)}
                    >
                      <td className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 group-hover:bg-[var(--paper)]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditor(person);
                          }}
                          aria-label={`Edit ${person.name}'s schedule`}
                          className="flex w-full flex-col text-left"
                        >
                          <span className="break-words text-hint font-medium text-[var(--ink)]">{person.name}</span>
                          <span className="text-[11px] text-[var(--muted)]">{staffRoleLabel(person.roleKind)}</span>
                        </button>
                      </td>
                      {WEEKDAY_ORDER.map((dayNum) => {
                        const isClosed = closedDays.has(dayNum);
                        const key = WEEKDAY_NUM_TO_STAFF_KEY[dayNum];
                        const entry = person.shiftSchedule?.[key];
                        const tpl = entry?.kind === 'template' ? templateById.get(entry.templateId) : undefined;
                        return (
                          <td key={dayNum} className="p-0.5 text-center">
                            <div className="flex min-h-[36px] items-center justify-center rounded-lg p-1">
                              {isClosed ? (
                                <span className="inline-block w-full truncate rounded border border-dashed border-[var(--border)]/70 bg-[var(--paper)]/30 px-1 py-0.5 text-caption text-[var(--muted)]/60">
                                  Closed
                                </span>
                              ) : entry?.kind === 'off' ? (
                                <span className="inline-block w-full truncate rounded border border-dashed border-[var(--border)] px-1 py-0.5 text-caption text-[var(--muted)]">
                                  Off
                                </span>
                              ) : tpl ? (
                                (() => {
                                  const pal = getTemplatePalette(tpl.id);
                                  return (
                                    <span
                                      className={`inline-block w-full break-words rounded border px-1 py-0.5 text-center text-caption font-semibold leading-tight ${pal.bg} ${pal.text} ${pal.border}`}
                                    >
                                      {tpl.name}
                                    </span>
                                  );
                                })()
                              ) : entry?.kind === 'custom' ? (
                                <span className="inline-block w-full truncate rounded border border-[var(--border)] bg-[var(--paper)] px-1 py-0.5 text-caption text-[var(--ink)]">
                                  {formatRange12h(entry.startMinute, entry.endMinute)}
                                </span>
                              ) : (
                                <span className="text-caption text-[var(--muted)]">Clinic hrs</span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                      <td className="sticky right-0 z-10 border-l border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-right group-hover:bg-[var(--paper)]">
                        <div className="flex flex-col items-end leading-tight">
                          <span className="text-xs font-semibold text-[var(--ink)]">{weekly.totalHours}h</span>
                          <span className="text-caption text-[var(--muted)]">
                            {weekly.usesClinicDefault ? 'Clinic hours' : `${weekly.activeDays} days`}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-2 tab:hidden">
            {activeStaff.map((person) => {
              const weekly = staffWeeklyHours(person.shiftSchedule, templates, clinic);
              return (
                <li key={person.id}>
                  <button
                    type="button"
                    aria-label={`Edit ${person.name}'s schedule`}
                    onClick={() => openEditor(person)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left hover:bg-[var(--paper)]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-[var(--ink)]">{person.name}</div>
                      <div className="text-xs text-[var(--muted)]">
                        {staffRoleLabel(person.roleKind)} · {weekly.totalHours}h ({weekly.usesClinicDefault ? 'Clinic hours' : `${weekly.activeDays} days`})
                      </div>
                    </div>
                    <span className="text-xs font-medium text-[var(--teal)]">Edit ›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {recount.dialog}
      {editing && (
        <SheetDialog
          open={true}
          title={`${editing.name} — Weekly shifts`}
          onClose={() => !busy && setEditing(null)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => void saveShifts()}>
                {busy ? 'Saving…' : 'Save shifts'}
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            {activeTemplates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5">
                <span className="text-xs font-medium text-[var(--muted)]">Quick fill all open days:</span>
                {activeTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={busy}
                    onClick={() => applyToAllOpenDays(`template:${tpl.id}`)}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                  >
                    {tpl.name}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => applyToAllOpenDays('default')}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Clinic hours
                </button>
              </div>
            )}

            <div className="space-y-2">
              {WEEKDAY_ORDER.map((dayNum) => {
                const isClosed = closedDays.has(dayNum);
                const key = WEEKDAY_NUM_TO_STAFF_KEY[dayNum];
                const label = WEEKDAY_META[dayNum].full;
                return (
                  <div key={dayNum} className="flex items-center justify-between gap-3">
                    <label htmlFor={`staff-shift-${key}`} className="w-24 shrink-0 text-xs font-medium text-[var(--ink)]">
                      {label}
                    </label>
                    {isClosed ? (
                      <span className="flex-1 text-xs text-[var(--muted)]">Clinic closed</span>
                    ) : (
                      <select
                        id={`staff-shift-${key}`}
                        aria-label={`${label} shift`}
                        className={inputCls}
                        value={encodeDayShift(draft[key])}
                        onChange={(e) => setWeekday(dayNum, e.target.value)}
                        disabled={busy}
                      >
                        <option value="default">Clinic hours</option>
                        {activeTemplates.map((tpl) => (
                          <option key={tpl.id} value={`template:${tpl.id}`}>
                            {tpl.name} ({formatRange12h(tpl.startMinute, tpl.endMinute)})
                          </option>
                        ))}
                        <option value="off">Off</option>
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
            <ErrorNote message={saveError} />
          </div>
        </SheetDialog>
      )}
    </SectionCard>
  );
}
