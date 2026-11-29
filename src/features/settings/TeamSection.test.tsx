// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Clinic, Therapist } from '@/domain/types';

let mailto: string | null = null;
vi.mock('@/lib/support', () => ({ upgradeMailto: () => mailto }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicTherapistPhotoUrl: () => null, publicLogoUrl: () => null }));

import {
  LockedInviteRow,
  showLockedInvite,
  TeamMemberCard,
  isTeamPersonInactive,
  filterTeamList,
  groupTeamByRole,
  type TeamPerson,
} from './TeamSection';

afterEach(() => {
  cleanup();
  mailto = null;
});

describe('locked invite row on one-login plans', () => {
  it('shows the locked row with an upgrade link when a support address is set', () => {
    mailto = 'mailto:help@example.com?subject=Upgrade';
    render(<LockedInviteRow clinicName="Apex" tierLabel="Solo" clinicId="c1" />);
    expect(screen.getByText('Invite a colleague with their own login')).toBeInTheDocument();
    expect(screen.getByText(/Available on Clinic and Clinic\+/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask to upgrade' })).toHaveAttribute('href', mailto);
  });

  it('says Contact us to upgrade when there is no support address', () => {
    render(<LockedInviteRow clinicName="Apex" tierLabel="Lite" clinicId="c1" />);
    expect(screen.getByText('Contact us to upgrade')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('is wanted on a one-login plan only, and only when plans are enforced', () => {
    expect(showLockedInvite({ enforcementEnabled: true, loading: false, maxMembers: 1 })).toBe(true);
    expect(showLockedInvite({ enforcementEnabled: true, loading: false, maxMembers: 5 })).toBe(false);
    expect(showLockedInvite({ enforcementEnabled: false, loading: false, maxMembers: 1 })).toBe(false);
    expect(showLockedInvite({ enforcementEnabled: true, loading: true, maxMembers: 1 })).toBe(false);
  });
});

const clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 17, closedWeekdays: [0], slotDurationMinutes: 30 } as Clinic;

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

describe('Team filters, Inactive rule, grouping, and Edit modal portal', () => {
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

  it('keeps a therapist converted to front desk active in All and Front desk, while a deactivated therapist stays only in Inactive', () => {
    expect(isTeamPersonInactive(convertedFrontDesk)).toBe(false);
    expect(isTeamPersonInactive(inactiveTherapist)).toBe(true);

    const list = [adminWhoTreats, convertedFrontDesk, activeTherapist, inactiveTherapist];
    expect(filterTeamList(list, 'all', true).map((p) => p.key)).toEqual(['u-admin', 'u-fd', 'u-th']);
    expect(filterTeamList(list, 'front_desk', true).map((p) => p.key)).toEqual(['u-fd']);
    expect(filterTeamList(list, 'inactive', true).map((p) => p.key)).toEqual(['t-gone']);
  });

  it('groups All by role (Admins, Therapists, Front desk) alphabetically, keeping treating admins in Admins', () => {
    const groups = groupTeamByRole([convertedFrontDesk, activeTherapist, adminWhoTreats]);
    expect(groups.map((g) => [g.label, g.people.map((p) => p.key)])).toEqual([
      ['Admins', ['u-admin']],
      ['Therapists', ['u-th']],
      ['Front desk', ['u-fd']],
    ]);
  });

  it('hides clinical roster fields on a front-desk card even when a historical inactive therapist row exists', () => {
    render(
      <TeamMemberCard
        person={convertedFrontDesk}
        membersLoaded
        clinicId="c1"
        isLastAdmin={false}
        revoking={false}
        resending={false}
        onRevoke={vi.fn()}
        onResend={vi.fn()}
        onSaved={vi.fn()}
        onDelete={vi.fn()}
        onPhotoUpload={vi.fn()}
        onDeactivate={vi.fn()}
        assignments={[]}
        templates={[]}
        clinic={clinic}
      />
    );
    expect(screen.queryByText(/Reg\. REG-1/)).toBeNull();
    expect(screen.queryByText('Not on online booking')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit hours' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for BM' }));
    expect(screen.queryByRole('menuitem', { name: 'Reactivate' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Revoke access' })).toBeInTheDocument();
  });

  it('shows Invite pending (not Active) for an invited member who has not accepted yet', () => {
    const invitedMember: TeamPerson = {
      key: 'u-inv',
      member: mkMember('u-inv', 'admin', 'Dheeraj Davis', 'invited'),
      therapist: mkTherapist('t-inv', 'Dheeraj Davis', true, 'u-inv'),
    };
    render(
      <TeamMemberCard
        person={invitedMember}
        membersLoaded
        clinicId="c1"
        isLastAdmin={false}
        revoking={false}
        resending={false}
        onRevoke={vi.fn()}
        onResend={vi.fn()}
        onSaved={vi.fn()}
        onDelete={vi.fn()}
        onPhotoUpload={vi.fn()}
        onDeactivate={vi.fn()}
        assignments={[]}
        templates={[]}
        clinic={clinic}
      />
    );
    expect(screen.getByText('Invited')).toBeInTheDocument();
    expect(screen.getByText('Invite pending')).toBeInTheDocument();
    expect(screen.queryByText(/^Active$/)).toBeNull();
  });

  it('portals the Edit modal of an inactive card directly under document.body (outside the card)', () => {
    const { container } = render(
      <TeamMemberCard
        person={inactiveTherapist}
        membersLoaded
        clinicId="c1"
        isLastAdmin={false}
        revoking={false}
        resending={false}
        onRevoke={vi.fn()}
        onResend={vi.fn()}
        onSaved={vi.fn()}
        onDelete={vi.fn()}
        onPhotoUpload={vi.fn()}
        onDeactivate={vi.fn()}
        assignments={[]}
        templates={[]}
        clinic={clinic}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit team member' });
    expect(dialog).toBeInTheDocument();
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });
});
