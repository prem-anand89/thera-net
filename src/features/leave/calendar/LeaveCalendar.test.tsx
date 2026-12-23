// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LeaveDay, LeaveRequest, LeaveType } from '@/domain/leave';
import { absenceItems, itemsFromRequests } from '@/domain/leaveCalendar';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '../useLeavePeople';
import type { MenuEntry } from './LeaveCalendar';
import type { LeaveCalendarData } from './useLeaveCalendarData';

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
/** Stands in for the page's own controls: the ⋯ choices as plain buttons. */
const actions = (menu: MenuEntry[]) => menu.map((m) => (
  <button key={m.label} type="button" onClick={m.onSelect}>
    {m.label}
  </button>
));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const props = { clinic, layout: 'month' as const, actions, appointments: [], ownBlocked: () => false, onRecordLeave: vi.fn(), onOpenInList: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T06:00:00Z'));
  current = make();
  daysAsked.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LeaveCalendar', () => {
  it('a bar opens its details; there is no list of what waits, no legend and no focus chips', () => {
    render(<LeaveCalendar {...props} />);
    expect(screen.queryByText(/Needs attention|waiting for you|Focus/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Dr Naveen, Casual/ }));
    expect(screen.getByRole('dialog', { name: 'Dr Naveen, leave details' })).toBeInTheDocument();
  });
  it('leave of someone no longer on the roster shows their name', () => {
    const gone = { ...rows[0], id: 'g1', therapistId: 'gone', status: 'approved', personName: 'Former Therapist', dayList: dl('2026-12-18'), startDate: '2026-12-18', endDate: '2026-12-18' } as LeaveRequest;
    current = make({ rows: [...rows, gone], items: itemsFromRequests([...rows, gone], keyOf) });
    render(<LeaveCalendar {...props} />);
    expect(screen.getAllByText('Former Therapist').length).toBeGreaterThan(0);
    expect(screen.queryByText('Someone')).toBeNull();
  });
  it('an absence with no leave is on the calendar', () => {
    render(<LeaveCalendar {...props} />);
    expect(screen.getByRole('button', { name: 'Reception, absent with no leave, 17 Dec' })).toHaveTextContent('Absent');
  });
  it('‹ goes to November and Today comes back; 2 weeks starts on Monday', () => {
    const { rerender } = render(<LeaveCalendar {...props} />);
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    press('Previous');
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    expect(daysAsked[daysAsked.length - 1][0]).toBe('2026-11-01');
    press('Today');
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    rerender(<LeaveCalendar {...props} layout="person" />);
    press('Show 2 weeks');
    const last = daysAsked[daysAsked.length - 1];
    expect([last[0], last[last.length - 1], last.length]).toEqual(['2026-12-21', '2027-01-03', 14]);
    press('Show the whole month');
    expect(daysAsked[daysAsked.length - 1]).toHaveLength(31);
  });
  it('Therapists only leaves out support staff, and shows as a chip that turns it off', () => {
    render(<LeaveCalendar {...props} />);
    press('Show therapists only');
    expect(screen.queryByRole('button', { name: /^Reception, absent/ })).toBeNull();
    press('Therapists only , show everyone');
    expect(screen.getByRole('button', { name: /^Reception, absent/ })).toBeInTheDocument();
  });
  it('People can hide those with no leave', () => {
    current = make({ people: [...people, p('zed', 'Zed')] });
    render(<LeaveCalendar {...props} layout="person" />);
    expect(screen.getByText('Zed')).toBeInTheDocument();
    press('Hide people with no leave');
    expect(screen.queryByText('Zed')).toBeNull();
    press('With leave only , show everyone');
    expect(screen.getByText('Zed')).toBeInTheDocument();
  });
});
