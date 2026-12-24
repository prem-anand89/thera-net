// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Therapist } from '@/domain/types';

let mailto: string | null = null;
vi.mock('@/lib/support', () => ({ upgradeMailto: () => mailto }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicTherapistPhotoUrl: () => null, publicLogoUrl: () => null }));

import {
  LockedInviteRow,
  showLockedInvite,
  teamLimitsLine,
  isTeamPersonInactive,
  type TeamPerson,
} from './TeamSection';
import { buildPeopleRows, peopleSummaryParts, parsePeopleFilter, rowMatchesFilter, type PeopleFilter } from '@/features/team/people/peopleRows';

afterEach(() => {
  cleanup();
  mailto = null;
});

describe('locked invite row on one-login plans', () => {
  it('shows the locked row with an upgrade link when a support address is set', () => {
    mailto = 'mailto:help@example.com?subject=Upgrade';
    render(<LockedInviteRow clinicName="Apex" tierLabel="Solo" clinicId="c1" />);
    expect(screen.getByText('Add another therapist')).toBeInTheDocument();
    expect(screen.getByText(/Available on Practice and above/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask to upgrade' })).toHaveAttribute('href', mailto);
  });

  it('says Contact us to upgrade when there is no support address', () => {
    render(<LockedInviteRow clinicName="Apex" tierLabel="Starter" clinicId="c1" />);
    expect(screen.getByText('Contact us to upgrade')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('says where the clinic stands against its plan in one line', () => {
    const plan = { enforcementEnabled: true, loading: false };
    expect(teamLimitsLine({ ...plan, maxTherapists: 5, maxFrontDesk: null }, 3, 1)).toBe('Your plan: 3 of 5 therapists · front desk logins are free');
    expect(teamLimitsLine({ ...plan, maxTherapists: 1, maxFrontDesk: 2 }, 1, 1)).toBe('Your plan: 1 of 1 therapist · 1 of 2 front desk logins');
    expect(teamLimitsLine({ ...plan, maxTherapists: 1, maxFrontDesk: 0 }, 1, 0)).toBe('Your plan: 1 of 1 therapist');
    expect(teamLimitsLine({ ...plan, maxTherapists: null, maxFrontDesk: null }, 3, 0)).toBeNull();
    expect(teamLimitsLine({ ...plan, enforcementEnabled: false, maxTherapists: 5, maxFrontDesk: null }, 3, 0)).toBeNull();
  });

  it('is wanted on a one-therapist plan only, and only when plans are enforced', () => {
    expect(showLockedInvite({ enforcementEnabled: true, loading: false, maxTherapists: 1 })).toBe(true);
    expect(showLockedInvite({ enforcementEnabled: true, loading: false, maxTherapists: 5 })).toBe(false);
    expect(showLockedInvite({ enforcementEnabled: false, loading: false, maxTherapists: 1 })).toBe(false);
    expect(showLockedInvite({ enforcementEnabled: true, loading: true, maxTherapists: 1 })).toBe(false);
  });
});


const mkTherapist = (id: string, name: string, active = true, userId: string | null = null): Therapist => ({
  id,
  clinicId: 'c1',
  name,
  active,
  userId,
  workingHours: null,
  registrationNo: 'REG-1',
  publicBookable: false,
  updatedAt: '',
});

const mkMember = (userId: string, role: string, displayName: string, status: 'active' | 'invited' = 'active') => ({
  userId,
  email: `${userId}@example.com`,
  role,
  displayName,
  status,
  invitedAt: null,
  lastSignInAt: null,
  lastActiveAt: null,
});

describe('Team filters, Inactive rule and grouping', () => {
  const adminWhoTreats: TeamPerson = {
    key: 'u-admin',
    member: mkMember('u-admin', 'admin', 'Dr Prem'),
    therapist: mkTherapist('t-admin', 'Dr Prem', true, 'u-admin'),
  };
  const convertedFrontDesk: TeamPerson = {
    key: 'u-fd',
    member: mkMember('u-fd', 'front_desk', 'BM'),
    therapist: mkTherapist('t-fd', 'BM', false, 'u-fd'),
  };
  const activeTherapist: TeamPerson = {
    key: 'u-th',
    member: mkMember('u-th', 'therapist', 'Dr Kiran'),
    therapist: mkTherapist('t-th', 'Dr Kiran', true, 'u-th'),
  };
  const inactiveTherapist: TeamPerson = {
    key: 't-gone',
    member: null,
    therapist: mkTherapist('t-gone', 'Aishwarya', false, null),
  };

  const rowsOf = () => buildPeopleRows([adminWhoTreats, convertedFrontDesk, activeTherapist, inactiveTherapist], [], true);
  const keys = (f: PeopleFilter) => rowsOf().filter((r) => rowMatchesFilter(r, f, true)).map((r) => r.person?.key);

  it('keeps a therapist converted to front desk active in All and Front desk & support, while a deactivated therapist stays only in Inactive', () => {
    expect(isTeamPersonInactive(convertedFrontDesk)).toBe(false);
    expect(isTeamPersonInactive(inactiveTherapist)).toBe(true);
    expect(keys('all')).toEqual(['u-th', 'u-admin', 'u-fd']);
    expect(keys('support')).toEqual(['u-fd']);
    expect(keys('inactive')).toEqual(['t-gone']);
  });

  it('sorts into Therapists, Admins & managers, Front desk & support, keeping a treating admin under Therapists, and filters Admins & managers by role', () => {
    expect(rowsOf().map((r) => [r.person?.key, r.section])).toEqual([
      ['t-gone', 'therapists'],
      ['u-th', 'therapists'],
      ['u-admin', 'therapists'],
      ['u-fd', 'support'],
    ]);
    expect(keys('leaders')).toEqual(['u-admin']);
    expect(keys('therapists')).toEqual(['u-th', 'u-admin']);
  });

  it('puts a front desk login with the shared-desk switch under Shared logins, apart from the people', () => {
    const desk: TeamPerson = { key: 'u-desk', member: { ...mkMember('u-desk', 'front_desk', 'Front desk'), sharedDesk: true }, therapist: null };
    const rows = buildPeopleRows([convertedFrontDesk, desk], [], true);
    expect(rows.map((r) => [r.person?.key, r.section])).toEqual([['u-fd', 'support'], ['u-desk', 'shared']]);
    expect(rows.filter((r) => rowMatchesFilter(r, 'shared', true)).map((r) => r.person?.key)).toEqual(['u-desk']);
  });

  it('reads old ?filter= values: admins and managers become Admins & managers, front_desk becomes Front desk & support, junk is All', () => {
    expect(parsePeopleFilter('admins')).toBe('leaders');
    expect(parsePeopleFilter('managers')).toBe('leaders');
    expect(parsePeopleFilter('front_desk')).toBe('support');
    expect(parsePeopleFilter('therapists')).toBe('therapists');
    expect(parsePeopleFilter('nope')).toBe('all');
    expect(parsePeopleFilter(undefined)).toBe('all');
  });
});

describe('Staff summary line', () => {
  it('uses the same number as the All chip, with the shared login named separately', () => {
    const adminWhoTreats: TeamPerson = {
      key: 'u-admin',
      member: mkMember('u-admin', 'admin', 'Dr Prem'),
      therapist: mkTherapist('t-admin', 'Dr Prem', true, 'u-admin'),
    };
    const therapist: TeamPerson = { key: 'u-th', member: mkMember('u-th', 'therapist', 'Dr Kiran'), therapist: mkTherapist('t-th', 'Dr Kiran', true, 'u-th') };
    const frontDesk: TeamPerson = { key: 'u-fd', member: mkMember('u-fd', 'front_desk', 'BM'), therapist: null };
    const desk: TeamPerson = { key: 'u-desk', member: { ...mkMember('u-desk', 'front_desk', 'Front desk'), sharedDesk: true }, therapist: null };
    const rows = buildPeopleRows([adminWhoTreats, therapist, frontDesk, desk], [], true);
    const allChip = rows.filter((r) => rowMatchesFilter(r, 'all', true)).length;
    const parts = peopleSummaryParts(rows, true, 0);
    expect(allChip).toBe(4);
    expect(parts[0]).toBe(`${allChip} people`);
    expect(parts[1]).toBe('1 shared login');
    expect(peopleSummaryParts(rows, true, 2)[2]).toBe('2 invites not accepted');
  });
});
