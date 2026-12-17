import type { Therapist } from '@/domain/types';
import type { MemberOnboardingStatus } from '@/domain/memberOnboarding';
import type { Department } from '@/domain/departments';
import { isUnlinked } from './teamLinking';

/** A clinic login as the member list returns it. */
export interface ClinicMember {
  userId: string;
  email: string;
  role: string;
  displayName: string | null;
  departments?: Department[] | null;
  status: MemberOnboardingStatus;
  invitedAt: string | null;
  lastSignInAt: string | null;
  lastActiveAt: string | null;
}

export interface TeamPerson {
  key: string;
  member: ClinicMember | null;
  therapist: Therapist | null;
}

export type TeamFilter = 'all' | 'admins' | 'managers' | 'therapists' | 'front_desk' | 'invited' | 'inactive' | 'unlinked';

export type TeamRoleGroupKey = 'admin' | 'manager' | 'therapist' | 'front_desk';

export interface TeamRoleGroup {
  key: TeamRoleGroupKey;
  label: string;
  people: TeamPerson[];
}

/**
 * A person is Inactive only if they have no active non-treating login (admin / manager / front_desk)
 * AND their therapist roster row is inactive. A front-desk, manager, or admin login whose historical
 * therapist row is inactive stays active in All and in their own role filter.
 */
export function isTeamPersonInactive(person: TeamPerson): boolean {
  const hasNonTreatingLogin = Boolean(
    person.member && (person.member.role === 'front_desk' || person.member.role === 'admin' || person.member.role === 'manager')
  );
  if (hasNonTreatingLogin) return false;
  return person.therapist?.active === false;
}

/** Role bucket for filters and All-view grouping: each person belongs to exactly one group. */
export function teamPersonRoleGroup(person: TeamPerson): TeamRoleGroupKey {
  if (person.member?.role === 'admin') return 'admin';
  if (person.member?.role === 'manager') return 'manager';
  if (person.member?.role === 'front_desk') return 'front_desk';
  return 'therapist';
}

export function filterTeamList(
  teamList: TeamPerson[],
  filter: TeamFilter,
  membersLoaded: boolean
): TeamPerson[] {
  if (filter === 'inactive') return teamList.filter(isTeamPersonInactive);
  const active = teamList.filter((p) => !isTeamPersonInactive(p));
  if (filter === 'admins') return active.filter((p) => teamPersonRoleGroup(p) === 'admin');
  if (filter === 'managers') return active.filter((p) => teamPersonRoleGroup(p) === 'manager');
  if (filter === 'therapists') return active.filter((p) => teamPersonRoleGroup(p) === 'therapist');
  if (filter === 'front_desk') return active.filter((p) => teamPersonRoleGroup(p) === 'front_desk');
  if (filter === 'invited') return active.filter((p) => Boolean(p.member && p.member.status !== 'active'));
  if (filter === 'unlinked') return active.filter((p) => isUnlinked(p, membersLoaded));
  return active;
}

const ROLE_GROUP_ORDER: { key: TeamRoleGroupKey; label: string }[] = [
  { key: 'admin', label: 'Admins' },
  { key: 'manager', label: 'Managers' },
  { key: 'therapist', label: 'Therapists' },
  { key: 'front_desk', label: 'Front desk' },
];

export function groupTeamByRole(people: TeamPerson[]): TeamRoleGroup[] {
  const byGroup = new Map<TeamRoleGroupKey, TeamPerson[]>([
    ['admin', []],
    ['manager', []],
    ['therapist', []],
    ['front_desk', []],
  ]);
  for (const p of people) {
    byGroup.get(teamPersonRoleGroup(p))!.push(p);
  }
  const byName = (a: TeamPerson, b: TeamPerson) => {
    const nameA = (a.member?.displayName || a.therapist?.name || a.member?.email || '').toLowerCase();
    const nameB = (b.member?.displayName || b.therapist?.name || b.member?.email || '').toLowerCase();
    return nameA.localeCompare(nameB);
  };
  return ROLE_GROUP_ORDER
    .map(({ key, label }) => ({ key, label, people: [...byGroup.get(key)!].sort(byName) }))
    .filter((g) => g.people.length > 0);
}

export function buildTeamList(members: ClinicMember[] | null, therapists: Therapist[] | null): TeamPerson[] {
  const map = new Map<string, TeamPerson>();

  if (members) {
    for (const m of members) {
      map.set(m.userId, { key: m.userId, member: m, therapist: null });
    }
  }

  if (therapists) {
    for (const t of therapists) {
      if (t.userId && map.has(t.userId)) {
        map.get(t.userId)!.therapist = t;
      } else {
        const key = t.userId ? t.userId : `t-${t.id}`;
        if (!map.has(key)) {
          map.set(key, { key, member: null, therapist: t });
        } else {
          map.get(key)!.therapist = t;
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const nameA = (a.member?.displayName || a.therapist?.name || a.member?.email || '').toLowerCase();
    const nameB = (b.member?.displayName || b.therapist?.name || b.member?.email || '').toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

