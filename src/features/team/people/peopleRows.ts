import type { ClinicStaff } from '@/domain/clinicStaff';
import { staffRoleLabel } from '@/domain/clinicStaff';
import type { Therapist } from '@/domain/types';
import { CLINIC_ROLE_LABELS, type ClinicRole } from '@/app/useClinicRole';
import { isTeamPersonInactive, type TeamPerson } from '@/features/settings/teamModel';
import { isUnlinked } from '@/features/settings/teamLinking';

/** Which page a person opens: the first of therapist, support staff, login (a login with neither roster row). */
export type PersonKind = 'therapist' | 'staff' | 'login';

export type StatusTone = 'ok' | 'wait' | 'off';

export interface PeopleRow {
  /** Stable React key. */
  key: string;
  kind: PersonKind;
  /** therapist id, staff id, or login user id (by kind). */
  id: string;
  name: string;
  email: string | null;
  roleLabel: string;
  /** The one account status ("Active", "Invited 8 Nov", "No login", "Inactive"). */
  status: string;
  /** The longer form for the page header ("Invited 8 Nov · not signed in yet"). */
  statusDetail: string;
  tone: StatusTone;
  /** "Last seen 4 Dec" or null. */
  lastSeen: string | null;
  /** Therapist rows only: the exception worth a caption. */
  doesNotTreat: boolean;
  person: TeamPerson | null;
  staff: ClinicStaff | null;
  /** The Staff tab section this person sits under. */
  section: PeopleSection;
}

/** The Staff tab's sections, in order: people who treat, admins and managers who don't, front desk and support, shared desk logins. */
export type PeopleSection = 'therapists' | 'leaders' | 'support' | 'shared';
export const PEOPLE_SECTIONS: readonly PeopleSection[] = ['therapists', 'leaders', 'support', 'shared'];
export const PEOPLE_SECTION_LABELS: Record<PeopleSection, string> = {
  therapists: 'Therapists',
  leaders: 'Admins & managers',
  support: 'Front desk & support',
  shared: 'Shared logins',
};

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Whether a therapist roster row counts for this person (an inactive row on a non-treating login does not). */
function hasLiveTherapistRow(person: TeamPerson): boolean {
  const t = person.therapist;
  if (!t) return false;
  const role = person.member?.role;
  return !((role === 'admin' || role === 'manager' || role === 'front_desk') && t.active === false);
}

/** The page a person opens: therapist, then staff, then login. */
export function personKindFor(person: TeamPerson | null, staff: ClinicStaff | null): PersonKind {
  if (person && hasLiveTherapistRow(person)) return 'therapist';
  if (staff) return 'staff';
  return 'login';
}

/** The account status shown once per person. */
export function accountStatus(person: TeamPerson, membersLoaded: boolean): { label: string; detail: string; tone: StatusTone } {
  const { member } = person;
  if (isTeamPersonInactive(person)) return { label: 'Inactive', detail: 'Inactive', tone: 'off' };
  if (member && member.status !== 'active') {
    if (member.status === 'link_opened') return { label: 'Setting up login', detail: 'Setting up their login', tone: 'wait' };
    const when = member.invitedAt ? ` ${shortDate(member.invitedAt)}` : '';
    return { label: `Invited${when}`, detail: `Invited${when} · not signed in yet`, tone: 'wait' };
  }
  if (isUnlinked(person, membersLoaded)) return { label: 'No login', detail: 'No login yet', tone: 'wait' };
  return { label: 'Active', detail: 'Active', tone: 'ok' };
}

/** A login that is the clinic's desk, not a person (a front desk login with the shared-desk switch on). */
export function isSharedDeskLogin(person: TeamPerson | null): boolean {
  return Boolean(person?.member && person.member.role === 'front_desk' && person.member.sharedDesk);
}

function sectionFor(person: TeamPerson, kind: PersonKind): PeopleSection {
  if (isSharedDeskLogin(person)) return 'shared';
  if (kind === 'therapist') return 'therapists';
  const role = person.member?.role;
  return role === 'admin' || role === 'manager' ? 'leaders' : 'support';
}

/**
 * One row per person: every login and therapist (`TeamPerson`) plus support staff. A staff row linked to a login merges
 * into that login's row (it is one person); the rest of the support staff follow as their own rows.
 */
export function buildPeopleRows(people: readonly TeamPerson[], staff: readonly ClinicStaff[], membersLoaded: boolean): PeopleRow[] {
  const liveStaff = staff.filter((s) => !s.deleted);
  const staffByUser = new Map(liveStaff.filter((s) => s.userId).map((s) => [s.userId as string, s]));
  const merged = new Set<string>();
  const rows: PeopleRow[] = [];

  for (const person of people) {
    const linked = person.member ? staffByUser.get(person.member.userId) ?? null : null;
    if (linked) merged.add(linked.id);
    const kind = personKindFor(person, linked);
    const status = accountStatus(person, membersLoaded);
    const name = person.member?.displayName || person.therapist?.name || person.member?.email || 'Unknown';
    const role = person.member ? ((person.member.role as Exclude<ClinicRole, 'unknown'>) ?? 'therapist') : 'therapist';
    rows.push({
      key: person.key,
      kind,
      id: kind === 'therapist' ? (person.therapist as Therapist).id : kind === 'staff' ? (linked as ClinicStaff).id : (person.member?.userId ?? person.key),
      name,
      email: person.member?.email ?? null,
      roleLabel: CLINIC_ROLE_LABELS[role] ?? role,
      status: status.label,
      statusDetail: status.detail,
      tone: status.tone,
      lastSeen: person.member?.lastSignInAt ? `Last seen ${shortDate(person.member.lastSignInAt)}` : null,
      doesNotTreat: kind !== 'therapist',
      person,
      staff: linked,
      section: sectionFor(person, kind),
    });
  }

  for (const s of liveStaff) {
    if (merged.has(s.id)) continue;
    rows.push({
      key: `s-${s.id}`,
      kind: 'staff',
      id: s.id,
      name: s.name,
      email: null,
      roleLabel: staffRoleLabel(s.roleKind),
      status: s.active ? 'Active' : 'Inactive',
      statusDetail: s.active ? 'Active' : 'Inactive',
      tone: s.active ? 'ok' : 'off',
      lastSeen: null,
      doesNotTreat: false,
      person: null,
      staff: s,
      section: 'support',
    });
  }

  const rank = (r: PeopleRow) => PEOPLE_SECTIONS.indexOf(r.section);
  return rows.sort((a, b) => rank(a) - rank(b) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

/** Where a row opens, as a router target. */
export function personTarget(row: Pick<PeopleRow, 'kind' | 'id'>): { to: '/team/therapists/$id' | '/team/staff/$id' | '/team/logins/$userId'; params: { id: string } | { userId: string } } {
  if (row.kind === 'therapist') return { to: '/team/therapists/$id', params: { id: row.id } };
  if (row.kind === 'staff') return { to: '/team/staff/$id', params: { id: row.id } };
  return { to: '/team/logins/$userId', params: { userId: row.id } };
}

/** Finds the row a person route names; the route's kind may differ from the row's (then the caller redirects). */
export function findRow(rows: readonly PeopleRow[], kind: PersonKind, id: string): PeopleRow | null {
  const exact = rows.find((r) => r.kind === kind && r.id === id);
  if (exact) return exact;
  // The same person through another door: a login or staff link for someone whose page is a different kind.
  return (
    rows.find((r) => r.person?.therapist?.id === id || r.staff?.id === id || r.person?.member?.userId === id || r.id === id) ?? null
  );
}

/** The Staff tab's filter chips. */
export type PeopleFilter = 'all' | 'therapists' | 'leaders' | 'support' | 'shared' | 'invited' | 'inactive' | 'unlinked';
export const PEOPLE_FILTERS: readonly PeopleFilter[] = ['all', 'therapists', 'leaders', 'support', 'shared', 'invited', 'inactive', 'unlinked'];

/** Reads a `?filter=`: the old role chips map onto the new ones, anything unknown falls back to All. */
export function parsePeopleFilter(raw: string | undefined): PeopleFilter {
  if (raw === 'admins' || raw === 'managers') return 'leaders';
  if (raw === 'front_desk') return 'support';
  return (PEOPLE_FILTERS as readonly string[]).includes(raw ?? '') ? (raw as PeopleFilter) : 'all';
}

/** Whether a row shows under a filter. Everything but Inactive shows only people who are not inactive. */
export function rowMatchesFilter(row: PeopleRow, filter: PeopleFilter, membersLoaded: boolean): boolean {
  const inactive = row.tone === 'off' && row.status === 'Inactive';
  if (filter === 'inactive') return inactive;
  if (inactive) return false;
  switch (filter) {
    case 'all':
      return true;
    case 'therapists':
    case 'support':
    case 'shared':
      return row.section === filter;
    case 'leaders':
      return row.person?.member?.role === 'admin' || row.person?.member?.role === 'manager';
    case 'invited':
      return Boolean(row.person?.member && row.person.member.status !== 'active');
    case 'unlinked':
      return Boolean(row.person && isUnlinked(row.person, membersLoaded));
  }
}

/** The Staff summary line: its number is the All chip's number, so the two never disagree. Shared logins are counted in it and named separately. */
export function peopleSummaryParts(rows: PeopleRow[], membersLoaded: boolean, invitesNotAccepted: number): string[] {
  const total = rows.filter((r) => rowMatchesFilter(r, 'all', membersLoaded)).length;
  const shared = rows.filter((r) => rowMatchesFilter(r, 'shared', membersLoaded)).length;
  return [
    `${total} ${total === 1 ? 'person' : 'people'}`,
    ...(shared > 0 ? [`${shared} shared login${shared === 1 ? '' : 's'}`] : []),
    ...(invitesNotAccepted > 0 ? [`${invitesNotAccepted} invite${invitesNotAccepted === 1 ? '' : 's'} not accepted`] : []),
  ];
}

/** A therapist or login with no sign-in set up (the card offers "Invite to log in"). Needs a person row; support staff are never unlinked. */
export function isUnlinkedRow(row: PeopleRow): boolean {
  return Boolean(row.person && row.person.therapist && !row.person.member && row.tone === 'wait');
}
