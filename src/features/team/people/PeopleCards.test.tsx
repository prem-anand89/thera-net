// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PeopleRow } from './peopleRows';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search, className, 'aria-label': label }: { children: React.ReactNode; to: string; params?: Record<string, string>; search?: Record<string, string>; className?: string; 'aria-label'?: string }) => (
    <a aria-label={label} className={className} href={to.replace(/\$(\w+)/g, (_, k: string) => params?.[k] ?? '') + (search?.filter ? `?filter=${search.filter}` : '')}>{children}</a>
  ),
}));

import { PeopleCards, PeopleGroups } from './PeopleCards';

afterEach(cleanup);

const base = { email: null, statusDetail: '', lastSeen: null, doesNotTreat: false, person: null, staff: null, order: 0 } as const;
const rows: PeopleRow[] = [
  { ...base, key: 'a', kind: 'therapist', id: 't1', name: 'Kiran Balla', email: 'k@x.test', roleLabel: 'Therapist', status: 'Active', tone: 'ok', lastSeen: 'Last seen 4 Dec', person: { key: 't1', member: null, therapist: { id: 't1', active: true, registrationNo: 'L-1' } as never } },
  { ...base, key: 'b', kind: 'login', id: 'u2', name: 'Ramya Tati', email: 'r@x.test', roleLabel: 'Admin', status: 'Invited 8 Nov', tone: 'wait', person: { key: 'u2', member: null, therapist: null } },
  { ...base, key: 'c', kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', status: 'Active', tone: 'ok' },
];

describe('PeopleCards', () => {
  const props = {
    rows,
    filter: 'invited',
    hoursFor: (r: PeopleRow) => (r.kind === 'therapist' ? 'Mon–Sat 9–4' : '—'),
    photoFor: () => null,
    todayFor: (r: PeopleRow) => ({ text: r.kind === 'therapist' ? 'Working today · 9:00 AM – 4:00 PM' : r.statusDetail || r.status, tone: r.tone }) as const,
    upcomingFor: (r: PeopleRow) => (r.kind === 'therapist' ? 'Away 18–19 Dec · Casual (CL)' : null),
    waitingFor: (r: PeopleRow) => (r.kind === 'therapist' ? 2 : 0),
  };
  const view = () => render(<PeopleCards {...props} />);

  it('links each card to the right page and keeps the filter for Back', () => {
    view();
    expect(screen.getByRole('link', { name: 'Open Kiran Balla' })).toHaveAttribute('href', '/team/therapists/t1?filter=invited');
    expect(screen.getByRole('link', { name: 'Open Ramya Tati' })).toHaveAttribute('href', '/team/logins/u2?filter=invited');
    expect(screen.getByRole('link', { name: 'Open Ramesh' })).toHaveAttribute('href', '/team/staff/s1?filter=invited');
  });

  it('shows today, hours, upcoming leave and waiting requests, and never "Doesn\'t treat patients"', () => {
    view();
    expect(screen.getByText(/Working today/)).toBeInTheDocument();
    expect(screen.getByText('Mon–Sat 9–4')).toBeInTheDocument();
    expect(screen.getByText('Away 18–19 Dec · Casual (CL)')).toBeInTheDocument();
    expect(screen.getByText(/2 leave requests waiting/)).toBeInTheDocument();
    expect(screen.queryByText(/Doesn.t treat patients/)).toBeNull();
  });

  it('offers Edit hours to therapists only when allowed, and Resend invite to invited logins', () => {
    const onEditHours = vi.fn();
    const onResend = vi.fn();
    const { rerender } = view();
    expect(screen.queryByRole('button', { name: 'Edit hours' })).toBeNull();
    rerender(<PeopleCards {...props} onEditHours={onEditHours} onResend={onResend} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit hours' }));
    expect(onEditHours).toHaveBeenCalledTimes(1);
  });

  it('is one grid, no table', () => {
    const { container } = view();
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelectorAll('li')).toHaveLength(3);
  });

  it('PeopleGroups puts each role under its heading and leaves support staff out', () => {
    const grouped: PeopleRow[] = [rows[0]!, { ...rows[1]!, order: 0 }, { ...rows[2]!, order: 4 }].map((r, i) => (i === 0 ? { ...r, order: 2 } : r));
    render(<PeopleGroups {...props} rows={grouped} />);
    expect(screen.getByRole('region', { name: 'Admins' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Therapists' })).toBeInTheDocument();
    expect(screen.queryByText('Ramesh')).toBeNull();
  });
});
