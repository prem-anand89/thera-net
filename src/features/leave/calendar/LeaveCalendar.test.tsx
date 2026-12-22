// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaveDay, LeaveRequest, LeaveType } from '@/domain/leave';
import { absenceItems, itemsFromRequests } from '@/domain/leaveCalendar';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '../useLeavePeople';
import type { LeaveCalendarData } from './useLeaveCalendarData';

let phone = false;
vi.mock('@/features/schedule/useIsPhone', () => ({ useIsPhone: () => phone }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [] }));
vi.mock('@/services', () => ({ repos: { clinicClosedDates: { listByClinic: vi.fn() } } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { decide: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
const daysAsked: string[][] = [];
let current: LeaveCalendarData;
vi.mock('./useLeaveCalendarData', () => ({
  useLeaveCalendarData: (_c: unknown, days: string[]) => {
    daysAsked.push(days);
    return current;
  },
}));

import { LeaveCalendar } from './LeaveCalendar';

const works = () => [{ start: 540, end: 1020 }];
const p = (id: string, label: string, kind: 'therapist' | 'staff' = 'therapist'): LeavePerson => ({
  key: `${kind === 'therapist' ? 't' : 's'}:${id}`, label, kind, color: '#468adb', userId: null, workingOn: works, closedOn: () => false,
  ...(kind === 'therapist' ? { therapistId: id } : { staffId: id }),
});
const people = [p('kiran', 'Kiran'), p('naveen', 'Dr Naveen'), p('sama', 'Sama'), p('rec', 'Reception', 'staff')];
const dl = (...d: string[]): LeaveDay[] => d.map((date) => ({ date, part: 'full' as const }));
const req = (id: string, who: string, type: LeaveType, dayList: LeaveDay[], status: LeaveRequest['status'] = 'approved', staff = false): LeaveRequest => ({
  id, clinicId: 'c', therapistId: staff ? null : who, staffId: staff ? who : null, leaveType: type, startDate: dayList[0].date, endDate: dayList[dayList.length - 1].date,
  days: dayList.length, dayList, reason: null, status, requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'u',
});
const rows = [
  req('w1', 'naveen', 'casual', dl('2026-12-23', '2026-12-24'), 'pending'),
  req('w2', 'kiran', 'casual', dl('2026-12-24'), 'pending'),
  req('w3', 'sama', 'earned', dl('2026-12-28'), 'pending'),
  req('a1', 'sama', 'casual', dl('2026-12-21', '2026-12-22', '2026-12-23')),
  req('a2', 'kiran', 'sick', [{ date: '2026-12-22', part: 'am' }]),
];
const keyOf = (r: LeaveRequest) => (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);
const make = (o: Partial<LeaveCalendarData> = {}): LeaveCalendarData => ({
  status: 'ready', error: null, people, rows, balances: [], cover: [], short: ['2026-12-23'], stale: [], reload: async () => {},
  absences: [{ personKey: 's:rec', date: '2026-12-17' }],
  items: [...itemsFromRequests(rows, keyOf), ...absenceItems([{ personKey: 's:rec', date: '2026-12-17' }])],
  ...o,
});
const clinic = { id: 'c1', name: 'C', timezone: 'Asia/Kolkata', minTherapistsIn: 3 } as unknown as Clinic;
const props = { clinic, appointments: [], ownBlocked: () => false, onRecordLeave: vi.fn(), onOpenInList: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T06:00:00Z'));
  phone = false;
  current = make();
  daysAsked.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LeaveCalendar', () => {
  it('shows what needs attention, and a chip opens the earliest waiting request', () => {
    render(<LeaveCalendar {...props} />);
    expect(screen.getByRole('button', { name: '3 waiting for you' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Short on Wed 23 Dec if approved' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reception absent Thu 17 Dec, no leave' })).toBeInTheDocument();
    expect(screen.getByText('Sama, Kiran (morning)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '3 waiting for you' }));
    expect(screen.getByRole('dialog', { name: 'Dr Naveen, leave details' })).toBeInTheDocument();
  });
  it('a leave that no longer matches the shift gets a chip, unless it is one you cannot change', () => {
    const a1 = rows.find((r) => r.id === 'a1')!;
    current = make({ stale: [{ request: a1, days: dl('2026-12-21', '2026-12-23'), before: 3, after: 2 }] });
    render(<LeaveCalendar {...props} />);
    expect(screen.getByRole('button', { name: /^Sama's leave .* no longer matches their shift$/ })).toBeInTheDocument();
    cleanup();
    render(<LeaveCalendar {...props} ownBlocked={(r) => r.id === 'a1'} />);
    expect(screen.queryByRole('button', { name: /no longer matches their shift/ })).toBeNull();
  });
  it('absences are one chip per person, and leave of someone no longer on the roster shows their name', () => {
    const gone = { ...rows[0], id: 'g1', therapistId: 'gone', status: 'approved', personName: 'Former Therapist', dayList: dl('2026-12-18'), startDate: '2026-12-18', endDate: '2026-12-18' } as LeaveRequest;
    const abs = [{ personKey: 's:rec', date: '2026-12-17' }, { personKey: 's:rec', date: '2026-12-19' }];
    current = make({ rows: [...rows, gone], absences: abs, items: [...itemsFromRequests([...rows, gone], keyOf), ...absenceItems(abs)] });
    render(<LeaveCalendar {...props} />);
    expect(screen.getByRole('button', { name: 'Reception absent Thu 17, Sat 19 Dec, no leave' })).toBeInTheDocument();
    expect(screen.getAllByText('Former Therapist').length).toBeGreaterThan(0);
    expect(screen.queryByText('Someone')).toBeNull();
  });
  it('a request you cannot decide is not counted as waiting for you', () => {
    render(<LeaveCalendar {...props} ownBlocked={(r) => r.id === 'w1'} />);
    expect(screen.getByRole('button', { name: '2 waiting for you' })).toBeInTheDocument();
  });
  it('with nothing to attend to, the row is not there', () => {
    current = make({ items: [], short: [], absences: [] });
    render(<LeaveCalendar {...props} />);
    expect(screen.queryByText('Needs attention')).toBeNull();
  });
  it('Focus dims everyone else, and a second click clears it', () => {
    render(<LeaveCalendar {...props} />);
    const focusKiran = screen.getByRole('button', { name: 'Kiran', pressed: false });
    fireEvent.click(focusKiran);
    expect(screen.getAllByRole('button', { name: /^Sama, Casual/ })[0].className).toContain('opacity-25');
    fireEvent.click(screen.getByRole('button', { name: 'Kiran', pressed: true }));
    expect(screen.getAllByRole('button', { name: /^Sama, Casual/ })[0].className).not.toContain('opacity-25');
  });
  it('‹ goes to November and Today comes back; By person 2 weeks starts on Monday', () => {
    render(<LeaveCalendar {...props} />);
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(daysAsked[daysAsked.length - 1][0]).toBe('2026-11-01');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'By person' }));
    fireEvent.click(screen.getByRole('button', { name: '2 weeks' }));
    const last = daysAsked[daysAsked.length - 1];
    expect([last[0], last[last.length - 1], last.length]).toEqual(['2026-12-21', '2027-01-03', 14]);
  });
  it('Support staff shows only the support-staff roster', () => {
    render(<LeaveCalendar {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'By person' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Show' }), { target: { value: 'staff' } });
    expect(screen.queryByText('Sama', { selector: 'span.truncate' })).toBeNull();
  });
  it('on a phone: a week strip and that day\'s list; a row opens the sheet', () => {
    phone = true;
    render(<LeaveCalendar {...props} />);
    expect(screen.queryByRole('button', { name: 'Month calendar' })).toBeNull();
    const strip = screen.getByRole('group', { name: 'Days of the week' });
    expect(within(strip).getAllByRole('button')).toHaveLength(7);
    expect(daysAsked[daysAsked.length - 1]).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    fireEvent.click(within(strip).getByRole('button', { name: 'Wed 23 Dec' }));
    const row = screen.getByRole('button', { name: /Dr Naveen · Casual/ });
    expect(row).toHaveTextContent('Waiting');
    fireEvent.click(row);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
