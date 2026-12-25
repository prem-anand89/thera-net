// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PeopleRow } from './peopleRows';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search, className, 'aria-label': label }: { children: React.ReactNode; to: string; params?: Record<string, string>; search?: Record<string, string | boolean>; className?: string; 'aria-label'?: string }) => (
    <a aria-label={label} className={className} href={to.replace(/\$(\w+)/g, (_, k: string) => params?.[k] ?? '') + (search?.filter ? `?filter=${search.filter}` : '') + (search?.invite ? '&invite=true' : '')}>{children}</a>
  ),
}));

import { PeopleCards, PeopleSections } from './PeopleCards';

afterEach(cleanup);

const base = { email: null, statusDetail: '', lastSeen: null, doesNotTreat: false, person: null, staff: null, section: 'support' } as const;
const rows: PeopleRow[] = [
  { ...base, key: 'a', kind: 'therapist', id: 't1', name: 'Kiran Balla', email: 'k@x.test', roleLabel: 'Therapist', status: 'Active', statusDetail: 'Active', tone: 'ok', section: 'therapists', person: { key: 't1', member: null, therapist: { id: 't1', active: true, registrationNo: 'L-1' } as never } },
  { ...base, key: 'b', kind: 'login', id: 'u2', name: 'Ramya Tati', email: 'r@x.test', roleLabel: 'Admin', status: 'Invited 8 Nov', statusDetail: 'Invited 8 Nov · not signed in yet', tone: 'wait', section: 'leaders', person: { key: 'u2', member: { userId: 'u2', email: 'r@x.test', role: 'admin', displayName: 'Ramya Tati', status: 'invited', invitedAt: null, lastSignInAt: null, lastActiveAt: null }, therapist: null } },
  { ...base, key: 'c', kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', status: 'Active', statusDetail: 'Active', tone: 'ok', staff: { id: 's1', roleKind: 'housekeeping', phone: '555-0177', userId: null } as never },
];

describe('PeopleCards', () => {
  const props = {
    rows,
    filter: 'invited',
    hoursFor: (r: PeopleRow) => (r.kind === 'therapist' ? 'Mon–Sat 9–4' : '—'),
    photoFor: () => null,
  };
  const view = (extra = {}) => render(<PeopleCards {...props} {...extra} />);

  it('links each card to the right page and keeps the filter for Back', () => {
    view();
    expect(screen.getByRole('link', { name: 'Open Kiran Balla' })).toHaveAttribute('href', '/team/therapists/t1?filter=invited');
    expect(screen.getByRole('link', { name: 'Open Ramya Tati' })).toHaveAttribute('href', '/team/logins/u2?filter=invited');
    expect(screen.getByRole('link', { name: 'Open Ramesh' })).toHaveAttribute('href', '/team/staff/s1?filter=invited');
  });

  it('has no "Open profile" button and no today line or leave; the account status shows only when the login is not active', () => {
    view();
    expect(screen.queryByText(/Open profile/)).toBeNull();
    expect(screen.queryByText(/Working today|On leave/)).toBeNull();
    expect(screen.getByText('Mon–Sat 9–4')).toBeInTheDocument();
    expect(screen.getByText('Invited 8 Nov · not signed in yet')).toBeInTheDocument();
    expect(screen.queryByText('Active')).toBeNull();
    expect(screen.queryByText(/Doesn.t treat patients/)).toBeNull();
  });

  it('keeps the quick actions as pills: Edit hours, Edit shifts, Record leave, Resend invite; none when there is nothing to do', () => {
    const onEditHours = vi.fn();
    const onRecordLeave = vi.fn();
    const onResend = vi.fn();
    view({ onEditHours, onRecordLeave, onResend });
    fireEvent.click(screen.getByRole('button', { name: 'Edit hours' }));
    expect(onEditHours).toHaveBeenCalledWith(rows[0]);
    expect(screen.getByRole('link', { name: 'Edit shifts' })).toHaveAttribute('href', '/team/staff/s1?filter=invited');
    expect(screen.getAllByRole('button', { name: 'Record leave' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Resend invite' }));
    expect(onResend).toHaveBeenCalledTimes(1);
  });

  it('offers Invite to log in to a therapist with no login, and no footer to an admin whose login is active', () => {
    const noLogin: PeopleRow = { ...rows[0]!, key: 'n', status: 'No login', statusDetail: 'No login yet', tone: 'wait' };
    const active: PeopleRow = { ...rows[1]!, key: 'z', tone: 'ok', status: 'Active', statusDetail: 'Active', person: { ...rows[1]!.person!, member: { ...rows[1]!.person!.member!, status: 'active' } } };
    render(<PeopleCards {...props} rows={[noLogin, active]} />);
    expect(screen.getByRole('link', { name: 'Invite to log in' }).getAttribute('href')).toContain('invite=true');
    expect(screen.queryByRole('button', { name: /Resend/ })).toBeNull();
  });

  it('is one grid, no table', () => {
    const { container } = view();
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelectorAll('li')).toHaveLength(3);
  });

  it('PeopleSections puts each person under its section heading with a count, and the shared desk login says who uses it', () => {
    const desk: PeopleRow = { ...base, key: 'd', kind: 'login', id: 'u9', name: 'Front desk', email: 'desk@x.test', roleLabel: 'Front desk', status: 'Active', statusDetail: 'Active', tone: 'ok', section: 'shared', person: { key: 'u9', member: { userId: 'u9', email: 'desk@x.test', role: 'front_desk', displayName: 'Front desk', status: 'active', invitedAt: null, lastSignInAt: null, lastActiveAt: null, sharedDesk: true }, therapist: null } };
    render(<PeopleSections {...props} rows={[...rows, desk]} usedBy={['Priya K']} />);
    expect(screen.getByRole('region', { name: 'Therapists' })).toHaveTextContent('Therapists (1)');
    expect(screen.getByRole('region', { name: 'Admins & managers' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Front desk & support' })).toHaveTextContent('Ramesh');
    expect(screen.getByRole('region', { name: 'Shared logins' })).toHaveTextContent('Used by Priya K');
    expect(screen.getByText('Shared desk login')).toBeInTheDocument();
  });
});
