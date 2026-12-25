// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clinic, Therapist } from '@/domain/types';
import type { TeamPerson } from '@/features/settings/teamModel';

const h = vi.hoisted(() => ({
  roster: [] as Therapist[],
  puts: [] as Therapist[],
  staff: [] as { userId: string | null; active: boolean; deleted: boolean }[],
  memberUpdates: [] as Record<string, unknown>[],
  invokes: [] as { name: string; body: Record<string, unknown> }[],
  /** The login the server holds for the roster row; 'error' = it cannot be read. */
  serverLogin: null as string | null,
}));

vi.mock('@/services', () => ({
  repos: {
    therapists: {
      list: async () => h.roster.map((t) => ({ ...t })),
      put: async (t: Therapist) => {
        h.puts.push(t);
      },
    },
  },
  clinicStaffService: { list: async () => h.staff },
}));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => (h.serverLogin === 'error' ? { data: null, error: { message: 'x' } } : { data: { user_id: h.serverLogin }, error: null }),
          }),
        }),
      }),
      update: (row: Record<string, unknown>) => {
        h.memberUpdates.push(row);
        return { eq: () => ({ eq: async () => ({ error: null }) }) };
      },
    }),
    functions: {
      invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
        h.invokes.push({ name, body: opts.body });
        return { data: { success: true }, error: null };
      },
    },
  }),
}));
vi.mock('@/lib/edgeFunctionError', () => ({ edgeFunctionErrorMessage: async () => 'edge error' }));

import { LAST_ADMIN_MESSAGE, saveAccess, saveCalendar, saveProfile, treatsAfterSave, treatsBoxStart, type PersonSaveContext } from './personSave';
import { ONE_ROSTER_MESSAGE } from '@/features/settings/teamLinking';

const clinic = { id: 'c1', name: 'Clinic', careLocations: ['clinic', 'home'] } as unknown as Clinic;
const oneDeptClinic = { id: 'c1', name: 'Clinic', careLocations: ['clinic'] } as unknown as Clinic;
const ctx = (over: Partial<PersonSaveContext> = {}): PersonSaveContext => ({ clinic, membersLoaded: true, isLastAdmin: false, loginsLocked: false, therapistLimit: null, ...over });

const therapist = (over: Partial<Therapist> = {}): Therapist =>
  ({ id: 't1', clinicId: 'c1', name: 'Dr Asha', active: true, userId: 'u1', registrationNo: 'R-1', qualification: 'MPT', designation: null, phone: '98', color: '#111111', publicBookable: true, updatedAt: '', ...over }) as Therapist;
const member = (role: string, over: Record<string, unknown> = {}) =>
  ({ userId: 'u1', email: 'a@x.test', role, displayName: 'Dr Asha', status: 'active', invitedAt: null, lastSignInAt: null, lastActiveAt: null, ...over }) as TeamPerson['member'];
const person = (m: TeamPerson['member'], t: Therapist | null): TeamPerson => ({ key: 'p', member: m, therapist: t }) as TeamPerson;
const access = (over: Partial<Parameters<typeof saveAccess>[2]> = {}) => ({ rolePicked: null, inviteEmail: '', departments: [], treats: true, ...over });

beforeEach(() => {
  h.roster = [];
  h.puts = [];
  h.staff = [];
  h.memberUpdates = [];
  h.invokes = [];
  h.serverLogin = null;
});

describe('treats patients', () => {
  it('front desk never, admins and managers by the box, a therapist keeps their row', () => {
    const t = person(member('therapist'), therapist({ active: false }));
    expect(treatsAfterSave('front_desk', t, true)).toBe(false);
    expect(treatsAfterSave('admin', t, true)).toBe(true);
    expect(treatsAfterSave('manager', t, false)).toBe(false);
    expect(treatsAfterSave('therapist', t, true)).toBe(false);
    expect(treatsAfterSave('therapist', person(member('admin'), null), false)).toBe(true);
  });
  it('the box starts from the roster row, else off for front desk and managers', () => {
    expect(treatsBoxStart(person(member('admin'), therapist({ active: false })))).toBe(false);
    expect(treatsBoxStart(person(member('manager'), null))).toBe(false);
    expect(treatsBoxStart(person(member('admin'), null))).toBe(true);
  });
});

describe('saveProfile', () => {
  it('writes the login name and only the profile fields of a fresh roster row', async () => {
    const stale = therapist({ color: '#111111' });
    h.roster = [therapist({ color: '#222222' })]; // another card changed the colour meanwhile
    const p = person(member('therapist'), stale);
    expect(await saveProfile(ctx(), p, { name: ' Dr Asha K ', registrationNo: 'R-2', qualification: '', designation: 'Senior', phone: '', joinedDate: '2025-03-12' })).toBeNull();
    expect(h.memberUpdates).toEqual([{ display_name: 'Dr Asha K' }]);
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0]).toMatchObject({ name: 'Dr Asha K', registrationNo: 'R-2', qualification: null, designation: 'Senior', phone: null, joinedDate: '2025-03-12', color: '#222222' });
  });
  it('keeps the joined date when it was not changed, and clears clinical fields for front desk', async () => {
    h.roster = [therapist({ joinedDate: '2024-01-01', active: false })];
    await saveProfile(ctx(), person(member('front_desk'), h.roster[0]), { name: 'Ritu', registrationNo: 'X', qualification: 'Y', designation: 'Z', phone: '9', joinedDate: '2024-01-01' });
    expect(h.puts[0]).toMatchObject({ registrationNo: null, qualification: null, designation: null, joinedDate: '2024-01-01' });
  });
});

describe('saveAccess', () => {
  it('refuses to demote the last admin and writes nothing', async () => {
    h.roster = [therapist()];
    expect(await saveAccess(ctx({ isLastAdmin: true }), person(member('admin'), therapist()), access({ rolePicked: 'therapist' }))).toBe(LAST_ADMIN_MESSAGE);
    expect(h.memberUpdates).toEqual([]);
    expect(h.puts).toEqual([]);
  });

  it('sends the role only when it changed, and departments only when the clinic has more than one', async () => {
    h.roster = [therapist()];
    await saveAccess(ctx(), person(member('admin'), therapist()), access({ rolePicked: 'admin', departments: ['clinic'] }));
    expect(h.memberUpdates).toEqual([{ departments: ['clinic'] }]);
    h.memberUpdates = [];
    await saveAccess(ctx({ clinic: oneDeptClinic }), person(member('admin'), therapist()), access({ rolePicked: 'manager' }));
    expect(h.memberUpdates).toEqual([{ role: 'manager' }]);
    h.memberUpdates = [];
    await saveAccess(ctx({ clinic: oneDeptClinic }), person(member('admin'), therapist()), access());
    expect(h.memberUpdates).toEqual([]);
  });

  it('all departments ticked saves as no restriction', async () => {
    h.roster = [therapist()];
    await saveAccess(ctx(), person(member('admin'), therapist()), access({ departments: ['clinic', 'home'] }));
    expect(h.memberUpdates).toEqual([{ departments: null }]);
    expect(h.puts[0].careLocations).toBeNull();
  });

  it('refuses a login on the support-staff roster from starting to treat', async () => {
    h.staff = [{ userId: 'u1', active: true, deleted: false }];
    expect(await saveAccess(ctx(), person(member('admin'), null), access({ treats: true }))).toBe(ONE_ROSTER_MESSAGE);
    expect(h.puts).toEqual([]);
    expect(h.memberUpdates).toEqual([]);
  });

  it('gives a login a new roster row in an unused colour when they start treating', async () => {
    h.roster = [therapist({ id: 'other', userId: 'u9', color: '#4a90d9' })];
    expect(await saveAccess(ctx(), person(member('admin'), null), access({ treats: true }))).toBeNull();
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0]).toMatchObject({ userId: 'u1', active: true, name: 'Dr Asha', publicBookable: true });
    expect(h.puts[0].color).not.toBe('#4a90d9');
  });

  it('turning treating off also hides them from online booking; front desk clears clinical fields', async () => {
    h.roster = [therapist()];
    await saveAccess(ctx(), person(member('admin'), therapist()), access({ treats: false }));
    expect(h.puts[0]).toMatchObject({ active: false, publicBookable: false, registrationNo: 'R-1' });
    h.puts = [];
    await saveAccess(ctx(), person(member('admin'), therapist()), access({ rolePicked: 'front_desk' }));
    expect(h.puts[0]).toMatchObject({ active: false, registrationNo: null, qualification: null, designation: null });
  });

  it('refuses to start someone treating patients when the plan has no therapist left, and writes nothing', async () => {
    h.roster = [therapist({ id: 't9', userId: 'u9' }), therapist({ active: false })];
    const p = person(member('admin'), therapist({ active: false }));
    expect(await saveAccess(ctx({ therapistLimit: 1 }), p, access({ treats: true }))).toMatch(/Your plan includes 1 therapist\./);
    expect(h.puts).toEqual([]);
    expect(h.memberUpdates).toEqual([]);
    expect(await saveAccess(ctx({ therapistLimit: 2 }), p, access({ treats: true }))).toBeNull();
  });
  it('a clinic over its limit can still edit someone who already treats', async () => {
    h.roster = [therapist(), therapist({ id: 't9', userId: 'u9' })];
    expect(await saveAccess(ctx({ therapistLimit: 1 }), person(member('admin'), therapist()), access({ treats: true }))).toBeNull();
  });
  it('does not switch a no-login team member back on (that is Start treating patients, with its own roster check)', async () => {
    const off = therapist({ id: 't1', userId: null, active: false });
    h.roster = [off, therapist({ id: 't2', userId: null, active: true })];
    expect(await saveAccess(ctx(), person(null, off), access({ treats: true }))).toBeNull();
    expect(h.puts[0].active).toBe(false);
  });

  it('invites an unlinked therapist, and drops the email when logins are locked', async () => {
    const unlinked = therapist({ userId: null });
    h.roster = [unlinked];
    await saveAccess(ctx(), person(null, unlinked), access({ inviteEmail: ' new@x.test ', rolePicked: 'therapist' }));
    expect(h.invokes).toEqual([{ name: 'invite-therapist', body: expect.objectContaining({ action: 'invite', email: 'new@x.test', role: 'therapist', name: 'Dr Asha' }) }]);
    h.invokes = [];
    await saveAccess(ctx({ loginsLocked: true }), person(null, unlinked), access({ inviteEmail: 'new@x.test' }));
    expect(h.invokes).toEqual([]);
  });

  it('keeps the login the invite linked on the server, instead of saving the older row over it', async () => {
    const unlinked = therapist({ userId: null });
    h.roster = [unlinked];
    h.serverLogin = 'new-login';
    await saveAccess(ctx(), person(null, unlinked), access({ inviteEmail: 'new@x.test' }));
    expect(h.puts).toEqual([expect.objectContaining({ id: 't1', userId: 'new-login' })]);
  });

  it('writes no roster row when the new link cannot be read', async () => {
    const unlinked = therapist({ userId: null });
    h.roster = [unlinked];
    h.serverLogin = 'error';
    expect(await saveAccess(ctx(), person(null, unlinked), access({ inviteEmail: 'new@x.test' }))).toBeNull();
    expect(h.puts).toEqual([]);
  });

  it('clears a revoked login left on the row before inviting again', async () => {
    const loose = therapist({ userId: 'revoked' });
    h.roster = [loose];
    h.serverLogin = 'new-login';
    await saveAccess(ctx(), person(null, loose), access({ inviteEmail: 'new@x.test' }));
    expect(h.memberUpdates).toEqual([{ user_id: null }]);
    expect(h.puts[0]).toMatchObject({ userId: 'new-login' });
  });

  it('never writes the other cards’ fields (name, colour, phone come from the fresh row)', async () => {
    h.roster = [therapist({ name: 'Renamed', color: '#222222', phone: '77' })];
    await saveAccess(ctx(), person(member('admin'), therapist()), access());
    expect(h.puts[0]).toMatchObject({ name: 'Renamed', color: '#222222', phone: '77' });
  });
});

describe('saveCalendar', () => {
  it('changes only the colour or booking, on the fresh row', async () => {
    h.roster = [therapist({ name: 'Renamed' })];
    await saveCalendar({ clinic }, 't1', { color: '#3bb98c' });
    expect(h.puts[0]).toMatchObject({ color: '#3bb98c', name: 'Renamed', publicBookable: true });
    await saveCalendar({ clinic }, 't1', { color: '' });
    expect(h.puts[1].color).toBeNull();
  });
  it('refuses online booking for someone who does not treat patients', async () => {
    h.roster = [therapist({ active: false })];
    expect(await saveCalendar({ clinic }, 't1', { publicBookable: true })).toMatch(/Treats patients/);
    expect(h.puts).toEqual([]);
  });
});
