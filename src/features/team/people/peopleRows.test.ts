import { describe, expect, it } from 'vitest';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { Therapist } from '@/domain/types';
import type { TeamPerson } from '@/features/settings/teamModel';
import { accountStatus, buildPeopleRows, findRow, personKindFor, personTarget } from './peopleRows';

const member = (over: Partial<NonNullable<TeamPerson['member']>> = {}): NonNullable<TeamPerson['member']> => ({
  userId: 'u1', email: 'a@x.test', role: 'therapist', displayName: 'Asha', status: 'active', invitedAt: null, lastSignInAt: '2026-12-04T10:00:00Z', lastActiveAt: null, ...over,
});
const therapist = (over: Partial<Therapist> = {}): Therapist => ({ id: 't1', clinicId: 'c', name: 'Asha', active: true, updatedAt: '', ...over });
const staff = (over: Partial<ClinicStaff> = {}): ClinicStaff => ({
  id: 's1', clinicId: 'c', userId: null, name: 'Ramesh', roleKind: 'housekeeping', phone: null, joinedDate: null, shiftSchedule: {}, active: true, deleted: false, updatedAt: '', ...over,
});

describe('personKindFor', () => {
  it('opens therapist first, then staff, then login', () => {
    expect(personKindFor({ key: 'a', member: member(), therapist: therapist() }, staff())).toBe('therapist');
    expect(personKindFor({ key: 'a', member: member({ role: 'front_desk' }), therapist: null }, staff())).toBe('staff');
    expect(personKindFor({ key: 'a', member: member({ role: 'admin' }), therapist: null }, null)).toBe('login');
  });
  it('an old inactive therapist row on a non-treating login does not count', () => {
    expect(personKindFor({ key: 'a', member: member({ role: 'admin' }), therapist: therapist({ active: false }) }, null)).toBe('login');
  });
});

describe('accountStatus', () => {
  it('gives one status per person', () => {
    expect(accountStatus({ key: 'a', member: member(), therapist: therapist() }, true).label).toBe('Active');
    expect(accountStatus({ key: 'a', member: member({ status: 'invited', invitedAt: '2026-11-08T00:00:00Z' }), therapist: null }, true)).toMatchObject({ tone: 'wait', detail: expect.stringContaining('not signed in yet') });
    expect(accountStatus({ key: 'a', member: member({ status: 'link_opened' }), therapist: null }, true).label).toBe('Setting up login');
    expect(accountStatus({ key: 'a', member: null, therapist: therapist() }, true).label).toBe('No login');
    expect(accountStatus({ key: 'a', member: null, therapist: therapist({ active: false }) }, true).label).toBe('Inactive');
  });
  it('does not read a therapist with a login as "No login" while the member list is still loading', () => {
    const linked = { key: 'a', member: null, therapist: therapist({ userId: 'u1' }) };
    expect(accountStatus(linked, false).label).toBe('Active');
    expect(accountStatus(linked, true).label).toBe('No login');
    expect(accountStatus({ key: 'b', member: null, therapist: therapist({ userId: null }) }, false).label).toBe('No login');
  });
});

describe('buildPeopleRows', () => {
  const people: TeamPerson[] = [
    { key: 'u1', member: member(), therapist: therapist() },
    { key: 'u2', member: member({ userId: 'u2', role: 'admin', displayName: 'Prem' }), therapist: null },
    { key: 'u3', member: member({ userId: 'u3', role: 'front_desk', displayName: 'BM' }), therapist: null },
  ];
  it('is one row per person in section order (treating, admins and managers, front desk and support); staff linked to a login merge into it', () => {
    const rows = buildPeopleRows(people, [staff({ id: 's9', userId: 'u3' }), staff()], true);
    expect(rows.map((r) => [r.name, r.kind, r.section])).toEqual([
      ['Asha', 'therapist', 'therapists'],
      ['Prem', 'login', 'leaders'],
      ['BM', 'staff', 'support'],
      ['Ramesh', 'staff', 'support'],
    ]);
    expect(rows.find((r) => r.name === 'BM')?.id).toBe('s9');
    expect(rows.find((r) => r.name === 'Ramesh')?.statusDetail).toBe('Active');
  });
  it('flags only non-therapist rows as not treating patients', () => {
    const rows = buildPeopleRows(people, [], true);
    expect(rows.find((r) => r.name === 'Asha')?.doesNotTreat).toBe(false);
    expect(rows.find((r) => r.name === 'Prem')?.doesNotTreat).toBe(true);
  });
  it('ignores deleted staff', () => {
    expect(buildPeopleRows([], [staff({ deleted: true })], true)).toEqual([]);
  });
});

describe('personTarget and findRow', () => {
  const rows = buildPeopleRows([{ key: 'u1', member: member(), therapist: therapist() }, { key: 'u2', member: member({ userId: 'u2', role: 'admin' }), therapist: null }], [], true);
  it('builds the router target by kind', () => {
    expect(personTarget({ kind: 'therapist', id: 't1' })).toEqual({ to: '/team/therapists/$id', params: { id: 't1' } });
    expect(personTarget({ kind: 'staff', id: 's1' })).toEqual({ to: '/team/staff/$id', params: { id: 's1' } });
    expect(personTarget({ kind: 'login', id: 'u2' })).toEqual({ to: '/team/logins/$userId', params: { userId: 'u2' } });
  });
  it('finds a row by kind and id, and the same person through another door', () => {
    expect(findRow(rows, 'therapist', 't1')?.name).toBe('Asha');
    expect(findRow(rows, 'login', 'u1')?.kind).toBe('therapist');
    expect(findRow(rows, 'login', 'nope')).toBeNull();
  });
});
