// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useMemo, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClinicStaff, StaffShiftSchedule } from '@/domain/clinicStaff';
import type { Clinic, DayShifts, ShiftTemplate, Therapist, TherapistShiftAssignment, WorkingHours } from '@/domain/types';
import { ShiftsTab } from './ShiftsTab';
import { hoursAfterTypeEdit } from './shiftUtils';
import { PendingShiftRequestsStrip } from './PendingShiftRequestsStrip';
import { ShiftRequestSheet } from '@/components/schedule/ShiftRequestSheet';

/**
 * The Shifts screens used the way people use them, against a small stand-in for the server that keeps what is saved: set a
 * week, close the sheet, look at the week, open it again. The tests of one sheet alone check a call was made; these check
 * that what someone set is what they see afterwards.
 */
type Row = TherapistShiftAssignment;
const server = vi.hoisted(() => ({ therapists: [] as unknown[], templates: [] as unknown[], rows: [] as unknown[], staff: [] as unknown[], n: 0, version: 0, subs: new Set<() => void>() })) as unknown as {
  therapists: Therapist[]; templates: ShiftTemplate[]; rows: Row[]; staff: ClinicStaff[]; n: number; version: number; subs: Set<() => void>;
};
const clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 18, closedWeekdays: [0], hrEnabled: true } as Clinic;
const bump = () => { server.version += 1; server.subs.forEach((f) => f()); };
const live = (therapistId: string) => server.rows.filter((r) => r.therapistId === therapistId && r.status === 'approved');
const setHours = (id: string, hours: unknown) => { server.therapists = server.therapists.map((t) => (t.id === id ? ({ ...t, workingHours: hours } as Therapist) : t)); };
const add = (r: Partial<Row>) => { server.rows = [...server.rows, { id: `r${++server.n}`, clinicId: 'c1', status: 'approved', customHours: null, shiftTemplateId: null, weekdays: null, breakStartMinute: null, note: null, createdAt: '2026-12-30T00:00:00Z', ...r } as Row]; };
const drop = (keep: (r: Row) => boolean) => { server.rows = server.rows.filter(keep); };
const rebuild = (id: string) => setHours(id, Object.fromEntries(live(id).flatMap((r) => { const t = server.templates.find((x) => x.id === r.shiftTemplateId)!; return r.weekdays!.map((d) => [String(d), [[t.startMinute, t.endMinute]]]); })));
const put = (id: string, template: string, days: number[], replaces: (r: Row) => boolean) => {
  drop((r) => r.therapistId !== id || r.status !== 'approved' || (r.shiftTemplateId !== null && !replaces(r)));
  server.rows = server.rows.map((r) => (r.therapistId === id && r.status === 'approved' ? { ...r, weekdays: r.weekdays!.filter((d) => !days.includes(d)) } : r)).filter((r) => r.shiftTemplateId === null || r.weekdays!.length > 0);
  add({ therapistId: id, shiftTemplateId: template, weekdays: days });
  rebuild(id);
};
const custom = (id: string, hours: WorkingHours | null, dayShifts: DayShifts | null = null) => { drop((r) => r.therapistId !== id || r.status !== 'approved'); if (hours) add({ therapistId: id, customHours: hours, dayShifts }); setHours(id, hours); };

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (query: () => unknown, deps: unknown[] = []) => {
    const v = useSyncExternalStore((f) => (server.subs.add(f), () => server.subs.delete(f)), () => server.version);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(query, [v, ...deps]);
  },
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canManageHr: true, isAdmin: true }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ can: () => true }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: async () => [] } }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => server.therapists },
    shiftTemplates: { list: () => server.templates },
    therapistShiftAssignments: { listByClinic: () => server.rows, listByTherapist: (id: string) => server.rows.filter((r) => r.therapistId === id) },
    appointments: { listByClinic: () => [] },
    clinicClosedDates: { listByClinic: async () => [] },
  },
  clinicStaffService: {
    list: async () => server.staff,
    updateShifts: async (id: string, shiftSchedule: StaffShiftSchedule) => {
      server.staff = server.staff.map((s) => (s.id === id ? { ...s, shiftSchedule } : s));
      window.dispatchEvent(new Event('theranet:clinic-staff-changed'));
    },
  },
  bookingService: {
    readBack: async () => undefined,
    assignShift: async (a: { therapistId: string; shiftTemplateId: string; weekdays: number[]; replacesId: string | null }) => { put(a.therapistId, a.shiftTemplateId, a.weekdays, (r) => r.id === a.replacesId); bump(); },
    updateShiftTemplate: async ({ templateId, ...p }: { templateId: string } & Partial<ShiftTemplate>) => {
      const after = { ...server.templates.find((t) => t.id === templateId)!, ...p };
      for (const id of new Set(server.rows.map((r) => r.therapistId))) setHours(id, hoursAfterTypeEdit({ therapistId: id, approved: server.rows, templates: server.templates, edited: after }));
      server.templates = server.templates.map((t) => (t.id === templateId ? after : t));
      bump();
    },
    assignCustomHours: async (id: string, hours: WorkingHours | null, dayShifts?: DayShifts) => { custom(id, hours, dayShifts); bump(); },
    requestShiftAssignment: async (a: { therapistId: string; shiftTemplateId: string; weekdays: number[] }) => { add({ therapistId: a.therapistId, shiftTemplateId: a.shiftTemplateId, weekdays: a.weekdays, status: 'pending' }); bump(); },
    requestCustomHours: async (therapistId: string, customHours: WorkingHours | null, _note: string | null, dayShifts?: DayShifts) => { add({ therapistId, customHours, dayShifts, status: 'pending' }); bump(); },
    approveShiftAssignment: async (id: string) => {
      const r = server.rows.find((x) => x.id === id)!;
      drop((x) => x.id !== id);
      if (r.shiftTemplateId) put(r.therapistId, r.shiftTemplateId, r.weekdays!, (x) => x.shiftTemplateId === r.shiftTemplateId);
      else custom(r.therapistId, r.customHours, r.dayShifts);
      bump();
    },
  },
}));

const type = (id: string, name: string, startMinute: number, endMinute: number) => ({ id, clinicId: 'c1', name, startMinute, endMinute, breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '' }) as ShiftTemplate;
beforeEach(() => {
  server.templates = [type('m', 'Morning', 540, 780), type('e', 'Evening', 840, 1080)];
  server.therapists = ['Asha', 'Bela'].map((name, i) => ({ id: `t${i}`, clinicId: 'c1', name, active: true, workingHours: null, updatedAt: '' }) as Therapist);
  server.staff = [{ id: 's1', clinicId: 'c1', userId: null, name: 'Ramesh', roleKind: 'front_desk', shiftSchedule: {}, active: true, deleted: false } as unknown as ClinicStaff];
  server.rows = [];
});
afterEach(cleanup);

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tap = (...days: string[]) => days.forEach((d) => click(new RegExp(`^${d}:`)));
const times = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText('Starts'), { target: { value: from } });
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: to } });
};
const openFor = (name: string) => fireEvent.click(within(screen.getByTestId('week-phone')).getByRole('button', { name: `Change ${name}'s shifts` }));
const save = async (button: string | RegExp = 'Save') => {
  click(button);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};
/** The week as the list shows it: "Morning, 9–1" a day, Monday to Saturday. */
const week = (name: string) => within(within(screen.getByTestId('week-phone')).getByRole('list', { name: `${name}'s week` })).getAllByRole('listitem').slice(0, 6).map((x) => x.getAttribute('aria-label')!.replace(/^\w+: /, ''));
const M = 'Morning, 9–1';
const E = 'Evening, 2–6';

describe('what is set is what is shown', () => {
  it('two shift types and two Custom times on different days, then one day changed without the rest', async () => {
    render(<ShiftsTab />);
    openFor('Asha');
    click('Morning');
    tap('Monday', 'Tuesday');
    click('Evening');
    tap('Wednesday');
    click('Custom');
    times('10:00', '12:00');
    tap('Thursday');
    times('15:00', '17:00');
    tap('Friday');
    click('Off');
    tap('Saturday');
    await save();
    expect(week('Asha')).toEqual([M, M, E, 'Custom, 10–12', 'Custom, 3–5', 'Off']);

    openFor('Asha');
    click('Evening');
    tap('Monday');
    expect(screen.getByTestId('what-changes')).toHaveTextContent('Mon: Morning 9–1 to Evening 2–6');
    await save();
    expect(week('Asha')).toEqual([E, M, E, 'Custom, 10–12', 'Custom, 3–5', 'Off']);
    expect(week('Bela')).toEqual(Array(6).fill('Clinic hours, 9–6'));
  });

  it('one Custom day in a shift week keeps the shift names, and taking it off brings back real shifts', async () => {
    render(<ShiftsTab />);
    openFor('Asha');
    click('Morning');
    click('Mon–Fri');
    click('Set it off');
    await save();
    expect(server.rows).toHaveLength(1);
    openFor('Asha');
    click('Custom');
    times('10:00', '12:00');
    tap('Saturday');
    await save();
    expect(week('Asha')).toEqual([M, M, M, M, M, 'Custom, 10–12']);
    openFor('Asha');
    click('Off');
    tap('Saturday');
    await save();
    expect(week('Asha')).toEqual([M, M, M, M, M, 'Off']);
    expect(server.rows).toMatchObject([{ shiftTemplateId: 'm', weekdays: [1, 2, 3, 4, 5] }]);
  });

  it('a shift type gets new times: its days in a mixed week move with it, the others stay', async () => {
    render(<ShiftsTab />);
    openFor('Asha');
    click('Morning');
    click('Mon–Fri');
    click('Custom');
    times('10:00', '12:00');
    tap('Saturday');
    await save();
    click('Shift types');
    click('Edit Morning');
    fireEvent.change(screen.getByLabelText('Shift starts'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByLabelText('Shift ends'), { target: { value: '12:00' } });
    expect(screen.queryByTestId('not-following')).toBeNull();
    expect(screen.getByTestId('what-changes')).toHaveTextContent('Asha: 9–1 to 8–12');
    await save();
    click('Week');
    expect(week('Asha')).toEqual([...Array(5).fill('Morning, 8–12'), 'Custom, 10–12']);
  });

  it('a shift on some days leaves the others on clinic hours, by name', async () => {
    render(<ShiftsTab />);
    openFor('Asha');
    click('Morning');
    tap('Monday');
    await save();
    expect(week('Asha')).toEqual([M, ...Array(5).fill('Clinic hours, 9–6')]);
  });

  it('several people at once, support staff among them: only the tapped days change', async () => {
    render(<ShiftsTab />);
    expect(await screen.findAllByText('Ramesh')).not.toHaveLength(0);
    openFor('Bela');
    click('Evening');
    click('All open days');
    await save();
    click('Set for several');
    click('Bela');
    click('Ramesh');
    click('Custom');
    times('10:00', '12:00');
    tap('Saturday');
    click('Morning');
    tap('Monday');
    await save('Save for 2');
    expect(week('Bela')).toEqual([M, E, E, E, E, 'Custom, 10–12']);
    await waitFor(() => expect(week('Ramesh')).toEqual([M, ...Array(4).fill('Clinic hours, 9–6'), 'Custom, 10–12']));
  });

  it('a therapist asks for a mixed week: Approvals shows it as asked, and approving gives exactly that', async () => {
    const me = server.therapists[0];
    const { unmount } = render(<ShiftRequestSheet open therapistId={me.id} currentWorkingHours={null} onClose={() => {}} />);
    click('Ask for a change');
    click('Morning');
    tap('Monday');
    click('Evening');
    tap('Tuesday');
    click('Set them off');
    click('Send request');
    await screen.findByText(/Sent for approval/);
    unmount();
    const { unmount: closeApprovals } = render(<PendingShiftRequestsStrip requests={server.rows} therapists={server.therapists} templates={server.templates} />);
    const asked = within(screen.getByRole('list', { name: 'The week Asha asked for' }));
    expect(asked.getByLabelText(`Monday: ${M}`)).toBeInTheDocument();
    expect(asked.getByLabelText(`Tuesday: ${E}`)).toBeInTheDocument();
    click('Approve');
    await waitFor(() => expect(server.rows.every((r) => r.status === 'approved')).toBe(true));
    closeApprovals();
    render(<ShiftsTab />);
    expect(week('Asha')).toEqual([M, E, 'Off', 'Off', 'Off', 'Off']);
  });
});
