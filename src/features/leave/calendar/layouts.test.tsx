// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaveDay, LeaveRequest, LeaveType } from '@/domain/leave';
import { coverFor, itemsFromRequests, type CalendarItem } from '@/domain/leaveCalendar';
import type { LeavePerson } from '../useLeavePeople';
import type { LeaveCalendarData } from './useLeaveCalendarData';
import { LeaveMonthCalendar } from './LeaveMonthCalendar';
import { LeaveByPerson } from './LeaveByPerson';

afterEach(cleanup);

const works = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() === 0 ? [] : [{ start: 540, end: 1020 }]);
const person = (id: string, label: string, kind: 'therapist' | 'staff' = 'therapist'): LeavePerson => ({
  key: `${kind === 'therapist' ? 't' : 's'}:${id}`, label, kind, color: '#468adb', userId: null, workingOn: works, closedOn: () => false,
  ...(kind === 'therapist' ? { therapistId: id } : { staffId: id }),
});
const days = (...d: string[]): LeaveDay[] => d.map((date) => ({ date, part: 'full' as const }));
const req = (id: string, who: string, type: LeaveType, dayList: LeaveDay[], status: LeaveRequest['status'] = 'approved'): LeaveRequest => ({
  id, clinicId: 'c', therapistId: who, staffId: null, leaveType: type, startDate: dayList[0].date, endDate: dayList[dayList.length - 1].date,
  days: dayList.reduce((n, d) => n + (d.part === 'full' ? 1 : 0.5), 0), dayList, reason: null, status, requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', updatedAt: 'u',
});

const people = [person('sama', 'Sama'), person('kiran', 'Kiran'), person('prem', 'Prem'), person('aish', 'Aishwarya')];
const rows = [
  req('r1', 'sama', 'casual', days('2026-12-21', '2026-12-22', '2026-12-23')),
  req('r2', 'aish', 'earned', days('2026-12-24', '2026-12-26', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'), 'pending'),
  req('r3', 'kiran', 'sick', [{ date: '2026-12-22', part: 'am' }]),
  req('r4', 'kiran', 'casual', days('2026-12-10')),
];
const monthDays = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const data = (o: Partial<LeaveCalendarData> = {}): LeaveCalendarData => {
  const items = itemsFromRequests(rows, (r) => `t:${r.therapistId}`);
  return {
    status: 'ready', error: null, people, rows, items, absences: [], balances: [], stale: [], reload: async () => {},
    cover: coverFor(monthDays, people.map((p) => ({ key: p.key, worksOn: (d: string) => works(d).length > 0 })), items),
    short: [], ...o,
  };
};
const base = { india: true, today: '2026-12-22', focus: null, selectedId: null, onSelect: vi.fn() };

describe('LeaveMonthCalendar', () => {
  it('draws one bar for a 3-day leave, with its type and length', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    const bars = screen.getAllByRole('button', { name: 'Sama, Casual leave (CL), 21–23 Dec, approved' });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveTextContent('Casual · 3d');
  });
  it('a leave across weeks shows → then ←, and says it is waiting', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    const bars = screen.getAllByRole('button', { name: /^Aishwarya, Earned leave/ });
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveTextContent('→');
    expect(bars[0]).not.toHaveTextContent('←');
    expect(bars[1]).toHaveTextContent('←');
    expect(bars[0]).toHaveTextContent('Earned · Waiting');
  });
  it('a half day says which half', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    expect(screen.getByRole('button', { name: /^Kiran, Sick leave \(SL\), 22 Dec, morning, approved/ })).toHaveTextContent('SL · AM');
  });
  it('cover turns amber only below the minimum', () => {
    const d = data({ cover: [{ date: '2026-12-23', inNow: 3, ifApproved: 2 }] });
    const { unmount } = render(<LeaveMonthCalendar {...base} min={3} data={d} month="2026-12" />);
    expect(screen.getByTestId('cover-2026-12-23')).toHaveTextContent('3→2 in');
    expect(screen.getByTestId('cover-2026-12-23').className).toContain('amber');
    unmount();
    render(<LeaveMonthCalendar {...base} min={null} data={d} month="2026-12" />);
    expect(screen.getByTestId('cover-2026-12-23').className).not.toContain('amber');
  });
  it('clicking a bar selects it; focus dims the others', () => {
    const onSelect = vi.fn();
    render(<LeaveMonthCalendar {...base} focus="t:kiran" onSelect={onSelect} min={null} data={data()} month="2026-12" />);
    const sama = screen.getByRole('button', { name: /^Sama/ });
    expect(sama.className).toContain('opacity-25');
    expect(screen.getByRole('button', { name: /^Kiran, Sick/ }).className).not.toContain('opacity-25');
    fireEvent.click(sama);
    expect((onSelect.mock.calls[0][0] as CalendarItem).id).toBe('r1');
  });
  it('a closed day shows its holiday name instead of the count', () => {
    const closedPeople = people.map((p) => ({ ...p, closedOn: (d: string) => d === '2026-12-25' }));
    render(<LeaveMonthCalendar {...base} min={null} data={data({ people: closedPeople })} month="2026-12" holidays={new Map([['2026-12-25', 'Christmas']])} />);
    expect(within(screen.getByTestId('day-2026-12-25')).getByText('Christmas')).toBeInTheDocument();
    expect(screen.queryByTestId('cover-2026-12-25')).toBeNull();
  });
});

describe('LeaveByPerson', () => {
  const twoWeeks = monthDays.slice(20, 31);
  it('2 weeks: a morning sick leave reads SL / AM, a 3-day leave reads Casual / 3 days', () => {
    render(<LeaveByPerson {...base} min={null} data={data()} days={twoWeeks} range="2w" onlyWithLeave={false} group="all" />);
    const sl = screen.getByRole('button', { name: /^Kiran, Sick leave/ });
    expect(sl).toHaveTextContent('SL');
    expect(sl).toHaveTextContent('AM');
    expect(screen.getByRole('button', { name: /^Sama, Casual/ })).toHaveTextContent('Casual3 days');
  });
  it('month: a one-day leave is the code, a half day is ½, and the month total is shown', () => {
    render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} range="m" onlyWithLeave={false} group="all" />);
    expect(screen.getByRole('button', { name: /^Kiran, Casual leave \(CL\), 10 Dec/ })).toHaveTextContent('CL');
    expect(screen.getByRole('button', { name: /^Kiran, Sick/ })).toHaveTextContent('½');
    expect(screen.getByText('CL 1 · SL ½')).toBeInTheDocument();
    expect(screen.getByText('+6 waiting')).toBeInTheDocument();
  });
  it('only people with leave hides Prem; a group filter hides the other roster', () => {
    const { unmount } = render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} range="m" onlyWithLeave group="all" />);
    expect(screen.queryByText('Prem')).toBeNull();
    expect(screen.getByText('Sama')).toBeInTheDocument();
    unmount();
    render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} range="m" onlyWithLeave={false} group="staff" />);
    expect(screen.queryByText('Sama')).toBeNull();
  });
  it('the therapists-in row shows the minimum and turns amber below it', () => {
    render(<LeaveByPerson {...base} min={4} data={data()} days={twoWeeks} range="2w" onlyWithLeave={false} group="all" />);
    expect(screen.getByText('Minimum 4')).toBeInTheDocument();
    expect(screen.getByTestId('cover-2026-12-23')).toHaveTextContent('3');
    expect(screen.getByTestId('cover-2026-12-23').className).toContain('amber');
  });
});
