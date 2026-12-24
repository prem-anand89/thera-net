// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { LeaveDay, LeaveRequest, LeaveType } from '@/domain/leave';
import { coverFor, itemsFromRequests, type CalendarItem } from '@/domain/leaveCalendar';
import type { LeavePerson } from '../useLeavePeople';
import type { LeaveCalendarData } from './useLeaveCalendarData';
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));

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
const base = { india: true, today: '2026-12-22', selectedId: null, onSelect: vi.fn() };

describe('LeaveMonthCalendar', () => {
  it('draws one bar for a 3-day leave, with its type', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    const bars = screen.getAllByRole('button', { name: 'Sama, Casual leave (CL), 21–23 Dec, approved' });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveTextContent(/^SamaCasual$/);
  });
  it('a leave across weeks is a bar in each, squared where it carries on, and says it is to approve', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    const bars = screen.getAllByRole('button', { name: /^Aishwarya, Earned leave/ });
    expect(bars).toHaveLength(2);
    expect(bars[0].className).toContain('rounded-r-none');
    expect(bars[0].className).not.toContain('rounded-l-none');
    expect(bars[1].className).toContain('rounded-l-none');
    expect(bars[0]).toHaveTextContent('Earned, to approve');
    expect(bars[0].className).toContain('border-dashed');
  });
  it('an approved leave that runs past the week says when it ends', () => {
    const r = req('r9', 'sama', 'earned', days('2026-12-31', '2027-01-01', '2027-01-02'));
    const long = { ...req('r8', 'sama', 'earned', days('2026-12-18', '2026-12-19', '2026-12-21')), id: 'r8' };
    render(<LeaveMonthCalendar {...base} min={null} data={data({ rows: [r, long], items: itemsFromRequests([r, long], (x) => `t:${x.therapistId}`) })} month="2026-12" />);
    expect(screen.getAllByRole('button', { name: /^Sama, Earned leave .*18–21 Dec/ })[0]).toHaveTextContent('Earned, to 21 Dec');
  });
  it('a leave that no longer matches the shift says Recount days', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data({ stale: [{ request: rows[0], days: days('2026-12-21'), before: 3, after: 1 }] })} month="2026-12" />);
    expect(screen.getByRole('button', { name: /^Sama, .*no longer matches the shift$/ })).toHaveTextContent('Recount days');
  });
  it('a half day says which half', () => {
    render(<LeaveMonthCalendar {...base} min={null} data={data()} month="2026-12" />);
    expect(screen.getByRole('button', { name: /^Kiran, Sick leave \(SL\), 22 Dec, morning, approved/ })).toHaveTextContent('Sick, AM');
  });
  it('says how many are in only on a day from today that is under the minimum', () => {
    const d = data({ cover: [{ date: '2026-12-21', inNow: 1, ifApproved: 1 }, { date: '2026-12-23', inNow: 3, ifApproved: 2 }, { date: '2026-12-24', inNow: 2, ifApproved: 2 }, { date: '2026-12-26', inNow: 4, ifApproved: 4 }] });
    const { unmount } = render(<LeaveMonthCalendar {...base} min={3} data={d} month="2026-12" />);
    expect(screen.getByTestId('cover-2026-12-23')).toHaveTextContent('2 in if approved');
    expect(screen.getByTestId('cover-2026-12-24')).toHaveTextContent('Only 2 in');
    expect(screen.queryByTestId('cover-2026-12-26')).toBeNull();
    expect(screen.queryByTestId('cover-2026-12-21')).toBeNull();
    unmount();
    render(<LeaveMonthCalendar {...base} min={null} data={d} month="2026-12" />);
    expect(screen.queryByTestId('cover-2026-12-23')).toBeNull();
  });
  it('clicking a bar selects it', () => {
    const onSelect = vi.fn();
    render(<LeaveMonthCalendar {...base} onSelect={onSelect} min={null} data={data()} month="2026-12" />);
    fireEvent.click(screen.getByRole('button', { name: /^Sama/ }));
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
  it('a one-day leave is the code, a half day too across its whole day, and the month total is shown', () => {
    render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} />);
    expect(screen.getByRole('button', { name: /^Kiran, Casual leave \(CL\), 10 Dec/ })).toHaveTextContent('CL');
    const half = screen.getByRole('button', { name: /^Kiran, Sick/ });
    expect(half).toHaveTextContent('SL');
    expect(half.style.gridColumn).toBe('44 / 46');
    expect(screen.getByText('CL 1 · SL ½')).toBeInTheDocument();
    expect(screen.getByText('+6 to approve')).toBeInTheDocument();
  });
  it('three days or more show the word, and the letters used are explained under the table', () => {
    render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} />);
    expect(screen.getByRole('button', { name: /^Sama, Casual leave/ })).toHaveTextContent('Casual3 days');
    expect(screen.getByText('CL: casual. SL: sick. EL: earned.')).toBeInTheDocument();
  });
  it('opens with today in view, and comes back to it when Today is pressed', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const of = (left: number, width: number) => ({ left, width, right: left + width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => null });
      return this.hasAttribute('data-today') ? of(900, 36) : this.hasAttribute('data-names') ? of(0, 192) : of(0, 788);
    });
    const { container, rerender } = render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} jumps={0} />);
    const box = container.querySelector('.overflow-x-auto') as HTMLElement;
    const opened = box.scrollLeft;
    expect(opened).toBeGreaterThan(0);
    box.scrollLeft = 5;
    rerender(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} jumps={0} />);
    expect(box.scrollLeft).toBe(5);
    rerender(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} jumps={1} />);
    expect(box.scrollLeft).toBeGreaterThan(5);
    rect.mockRestore();
  });
  it('a free working day records leave for them on that date', () => {
    const onPickDay = vi.fn();
    render(<LeaveByPerson {...base} min={null} data={data()} days={monthDays} onPickDay={onPickDay} />);
    // The 20th is a Sunday, off for everyone.
    expect(screen.queryByRole('button', { name: 'Record leave for Prem on 20 Dec' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Record leave for Prem on 22 Dec' }));
    expect(onPickDay).toHaveBeenCalledWith('t:prem', '2026-12-22');
  });
  it('the therapists-in row shows the minimum and turns amber below it', () => {
    render(<LeaveByPerson {...base} min={4} data={data()} days={monthDays} />);
    expect(screen.getByText('Minimum 4')).toBeInTheDocument();
    expect(screen.getByTestId('cover-2026-12-23')).toHaveTextContent('3');
    expect(screen.getByTestId('cover-2026-12-23').className).toContain('amber');
  });
});
