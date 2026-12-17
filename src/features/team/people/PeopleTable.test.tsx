// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PeopleRow } from './peopleRows';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search, className }: { children: React.ReactNode; to: string; params?: Record<string, string>; search?: Record<string, string>; className?: string }) => (
    <a className={className} href={to.replace(/\$(\w+)/g, (_, k: string) => params?.[k] ?? '') + (search?.filter ? `?filter=${search.filter}` : '')}>{children}</a>
  ),
}));

import { PeopleTable } from './PeopleTable';

afterEach(cleanup);

const base = { email: null, statusDetail: '', lastSeen: null, doesNotTreat: false, person: null, staff: null, order: 0 } as const;
const rows: PeopleRow[] = [
  { ...base, key: 'a', kind: 'therapist', id: 't1', name: 'Kiran Balla', email: 'k@x.test', roleLabel: 'Therapist', status: 'Active', tone: 'ok', lastSeen: 'Last seen 4 Dec' },
  { ...base, key: 'b', kind: 'login', id: 'u2', name: 'Ramya Tati', email: 'r@x.test', roleLabel: 'Admin', status: 'Invited 8 Nov', tone: 'wait', person: { key: 'u2', member: null, therapist: null } },
  { ...base, key: 'c', kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', status: 'Active', tone: 'ok' },
];

describe('PeopleTable', () => {
  const view = () => render(<PeopleTable rows={rows} filter="invited" hoursFor={(r) => (r.kind === 'therapist' ? 'Mon–Sat 9–4' : '—')} photoFor={() => null} />);

  it('links each person to the right page and keeps the filter for Back', () => {
    view();
    expect(screen.getAllByRole('link', { name: /Kiran Balla/ })[0]).toHaveAttribute('href', '/team/therapists/t1?filter=invited');
    expect(screen.getAllByRole('link', { name: /Ramya Tati/ })[0]).toHaveAttribute('href', '/team/logins/u2?filter=invited');
    expect(screen.getAllByRole('link', { name: /Ramesh/ })[0]).toHaveAttribute('href', '/team/staff/s1?filter=invited');
  });

  it('shows one status per person, the hours, and the "Doesn\'t treat patients" caption only on login rows', () => {
    view();
    expect(screen.getAllByText('Invited 8 Nov').length).toBeGreaterThan(0);
    expect(screen.queryByText('Invite pending')).toBeNull();
    expect(screen.getAllByText('Mon–Sat 9–4').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Doesn.t treat patients/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Treats patients')).toBeNull();
  });

  it('has a table for tablets and up and cards for phones', () => {
    const { container } = view();
    expect(container.querySelector('table')).toBeTruthy();
    expect(container.querySelector('ul')).toBeTruthy();
  });
});
