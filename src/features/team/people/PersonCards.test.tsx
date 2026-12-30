// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic, Therapist } from '@/domain/types';
import type { TeamPerson } from '@/features/settings/teamModel';

const h = vi.hoisted(() => ({
  roster: [] as unknown[],
  puts: [] as Record<string, unknown>[],
  memberUpdates: [] as Record<string, unknown>[],
  client: null as unknown,
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
}));
const clearSig = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

// The bookings count is a number; every other live query here is a list.
const booked = vi.hoisted(() => ({ n: 0 }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (_: unknown, deps: unknown[]) => (deps?.length === 2 ? booked.n : []) }));
vi.mock('@/services', () => ({
  repos: {
    therapists: {
      list: async () => h.roster,
      put: async (t: Record<string, unknown>) => {
        h.puts.push(t);
      },
    },
  },
  clinicStaffService: { list: async () => [], save: vi.fn() },
}));
vi.mock('@/services/therapistSignatureService', () => ({ clearTherapistSignature: (...a: unknown[]) => clearSig(...a) }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => h.client,
  publicTherapistPhotoUrl: () => null,
  publicLogoUrl: (p: string | null | undefined) => (p ? `https://cdn.test/${p}` : null),
}));

import { AccessCard, CalendarCard, ProfileCard, SignatureBlock, serviceLength, type AccessExtras, type CardEnv } from './PersonCards';

const clinic = { id: 'c1', name: 'Clinic', careLocations: ['clinic'] } as unknown as Clinic;
const multi = { id: 'c1', name: 'Clinic', careLocations: ['clinic', 'home', 'ward'] } as unknown as Clinic;
const therapist = (over: Partial<Therapist> = {}): Therapist => ({ id: 't1', clinicId: 'c1', name: 'Dr Linked', active: true, userId: 'u1', updatedAt: '', ...over }) as Therapist;
const member = (role: string, over: Record<string, unknown> = {}) => ({ userId: 'u1', email: 'a@b.c', role, displayName: 'Dr Linked', status: 'active', invitedAt: null, lastSignInAt: null, lastActiveAt: null, ...over });
const person = (m: ReturnType<typeof member> | null, t: Therapist | null): TeamPerson => ({ key: 'p', member: m, therapist: t }) as unknown as TeamPerson;
const env = (c: Clinic, over: Partial<CardEnv['ctx']> = {}, onSaved = vi.fn()): CardEnv => ({ clinic: c, onSaved, ctx: { clinic: c, membersLoaded: true, isLastAdmin: false, loginsLocked: false, therapistLimit: null, ...over } });
const extras = { loginsHint: '', canAddManager: false, lastDeskWarning: false };
const access = (p: TeamPerson, e: CardEnv, ex: AccessExtras = extras, isLastAdmin = false) => (
  <AccessCard person={p} env={e} extras={ex} isLastAdmin={isLastAdmin} footer={null} />
);
const edit = () => fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => {
  h.roster = [];
  h.puts = [];
  h.memberUpdates = [];
  clearSig.mockClear();
  h.rpcs = [];
  h.client = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      h.rpcs.push({ name, args });
      return { error: null };
    },
    from: () => ({
      update: (row: Record<string, unknown>) => {
        h.memberUpdates.push(row);
        return { eq: () => ({ eq: async () => ({ error: null }) }) };
      },
    }),
  };
});
afterEach(() => {
  cleanup();
  h.client = null;
});

describe('Access card: role', () => {
  it('waits for the member list, then shows the real role, and saving writes no role', async () => {
    const t = therapist();
    const { rerender } = render(access(person(null, t), env(clinic, { membersLoaded: false })));
    edit();
    expect(screen.queryByRole('combobox', { name: 'Role' })).toBeNull();
    rerender(access(person(member('admin'), t), env(clinic)));
    expect(screen.getByRole('combobox', { name: 'Role' })).toHaveValue('admin');
    h.roster = [t];
    save();
    await waitFor(() => expect(h.puts).toHaveLength(1));
    expect(h.memberUpdates).toEqual([]);
  });

  it('writes the role only when a different one is picked', async () => {
    h.roster = [therapist({ active: false })];
    render(access(person(member('front_desk'), therapist({ active: false })), env(clinic)));
    edit();
    fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), { target: { value: 'admin' } });
    save();
    await waitFor(() => expect(h.memberUpdates).toEqual([{ role: 'admin' }]));
  });

  it('refuses to demote the last admin, in the card, writing nothing', async () => {
    h.roster = [therapist()];
    render(access(person(member('admin'), therapist()), { ...env(clinic), ctx: { ...env(clinic).ctx, isLastAdmin: true } }, extras, true));
    edit();
    fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), { target: { value: 'therapist' } });
    save();
    expect(await screen.findAllByText(/at least one admin/)).not.toHaveLength(0);
    expect(h.memberUpdates).toEqual([]);
  });

  it('warns before the last desk login changes role', () => {
    render(access(person(member('front_desk'), null), env(clinic), { ...extras, lastDeskWarning: true }));
    edit();
    fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), { target: { value: 'therapist' } });
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('offers Manager only when the plan allows it', () => {
    render(access(person(member('therapist'), therapist()), env(clinic)));
    edit();
    expect(screen.queryByRole('option', { name: 'Manager' })).toBeNull();
    cleanup();
    render(access(person(member('therapist'), therapist()), env(clinic), { ...extras, canAddManager: true }));
    edit();
    expect(screen.getByRole('option', { name: 'Manager' })).toBeInTheDocument();
  });
});

describe('Access card: departments', () => {
  it('hides the field for a one-department clinic', () => {
    render(access(person(member('therapist'), therapist()), env(clinic)));
    edit();
    expect(screen.queryByText('Works in')).toBeNull();
  });

  it('shows "Works in" for a therapist and saves a subset', async () => {
    h.roster = [therapist()];
    render(access(person(member('therapist'), therapist()), env(multi)));
    edit();
    expect(screen.getByText('Works in')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'OP' }));
    save();
    await waitFor(() => expect(h.memberUpdates).toEqual([{ departments: ['clinic'] }]));
  });

  it('saves null when all or none are ticked, and says "Places" for someone who does not treat', async () => {
    h.roster = [therapist()];
    render(access(person(member('therapist'), therapist()), env(multi)));
    edit();
    save();
    await waitFor(() => expect(h.memberUpdates).toEqual([{ departments: null }]));
    cleanup();
    render(access(person(member('front_desk'), null), env(multi)));
    edit();
    expect(screen.getByText('Places')).toBeInTheDocument();
    expect(screen.queryByText('Works in')).toBeNull();
  });
});

describe('Access card: login and Treats patients', () => {
  it('locks "Email for login" at the plan limit and says why', () => {
    render(access(person(null, therapist({ userId: null })), env(clinic, { loginsLocked: true }), { ...extras, loginsHint: 'Practice includes 8 logins' }));
    edit();
    const box = screen.getByLabelText('Email for login');
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute('placeholder', 'No logins left on your plan');
    expect(screen.getByText(/Your plan's logins are all in use; Practice includes 8 logins/)).toBeInTheDocument();
  });

  it('leaves it typeable below the limit, with no hint', () => {
    render(access(person(null, therapist({ userId: null })), env(clinic)));
    edit();
    const box = screen.getByLabelText('Email for login');
    expect(box).toBeEnabled();
    fireEvent.change(box, { target: { value: 'kiran@example.com' } });
    expect(box).toHaveValue('kiran@example.com');
    expect(screen.queryByText(/logins are all in use/)).toBeNull();
  });

  it('a therapist has no Treats patients choice; an admin has the box with its hint; front desk has none', () => {
    render(access(person(member('therapist'), therapist()), env(clinic)));
    edit();
    expect(screen.queryByRole('checkbox', { name: 'Treats patients' })).toBeNull();
    cleanup();
    render(access(person(member('admin'), therapist()), env(clinic)));
    edit();
    expect(screen.getByRole('checkbox', { name: 'Treats patients' })).toBeChecked();
    expect(screen.getByText('Appears in the schedule and can be chosen on visits.')).toBeInTheDocument();
    cleanup();
    render(access(person(member('front_desk'), null), env(clinic)));
    edit();
    expect(screen.queryByRole('checkbox', { name: 'Treats patients' })).toBeNull();
  });

  it('Cancel leaves the card as it was', () => {
    render(access(person(member('admin'), null), env(clinic)));
    edit();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Treats patients' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // An admin with no roster row starts as treating patients; ticking the box off and cancelling leaves that as it was.
    expect(screen.getByText('Treats patients').nextSibling).toHaveTextContent('Yes');
  });
});

describe('Access card: shared desk login', () => {
  it('a front desk login can be marked as the shared desk; the server call carries the user and the switch', async () => {
    render(access(person(member('front_desk', { userId: 'u9' }), null), env(clinic)));
    edit();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Shared desk login' }));
    save();
    await waitFor(() => expect(h.rpcs).toEqual([{ name: 'set_member_shared_desk', args: { p_clinic: 'c1', p_user: 'u9', p_on: true } }]));
  });

  it('is not offered for any other role, and an unchanged switch calls nothing', async () => {
    const { unmount } = render(access(person(member('admin'), therapist()), env(clinic)));
    edit();
    expect(screen.queryByRole('checkbox', { name: 'Shared desk login' })).toBeNull();
    unmount();
    render(access(person(member('front_desk', { userId: 'u9', sharedDesk: true }), null), env(clinic)));
    expect(screen.getByText('Yes · not a person')).toBeInTheDocument();
    edit();
    expect(screen.getByRole('checkbox', { name: 'Shared desk login' })).toBeChecked();
    save();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    expect(h.rpcs).toEqual([]);
  });
});

describe('Profile card', () => {
  const today = '2026-12-17';

  it('edits qualification and designation and saves them on the therapist row', async () => {
    const t = therapist({ qualification: 'BPT', designation: 'Physiotherapist' });
    h.roster = [t];
    const onSaved = vi.fn();
    render(<ProfileCard person={person(member('therapist'), t)} env={env(clinic, {}, onSaved)} canEdit today={today} openSignal={0} />);
    edit();
    fireEvent.change(screen.getByLabelText('Qualification'), { target: { value: 'MPT (Ortho)' } });
    fireEvent.change(screen.getByLabelText('Designation'), { target: { value: 'Senior Physiotherapist' } });
    save();
    await waitFor(() => expect(h.puts).toEqual([expect.objectContaining({ qualification: 'MPT (Ortho)', designation: 'Senior Physiotherapist' })]));
    expect(h.memberUpdates).toEqual([{ display_name: 'Dr Linked' }]);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('shows the signature as a row of the card: the thumbnail with Remove for an admin, or where it comes from', () => {
    const t = therapist({ signaturePath: 'c1/t1-sig.png' });
    const { unmount } = render(<ProfileCard person={person(member('therapist'), t)} env={env(clinic)} canEdit today={today} />);
    expect(screen.getByText('Signature')).toBeInTheDocument();
    expect(screen.getByAltText('Dr Linked signature')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove signature' })).toBeInTheDocument();
    unmount();
    render(<ProfileCard person={person(member('therapist'), therapist())} env={env(clinic)} canEdit={false} today={today} />);
    expect(screen.getByText(/Not uploaded · they add it under My account/)).toBeInTheDocument();
  });

  it('a manager (read only) sees the facts and no Edit button; empty fields read Not set', () => {
    render(<ProfileCard person={person(member('therapist'), therapist())} env={env(clinic)} canEdit={false} today={today} openSignal={0} />);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getAllByText('Not set').length).toBeGreaterThan(0);
  });

  it('an admin gets "+ Add" for an empty field, and it opens the same fields', () => {
    render(<ProfileCard person={person(member('therapist'), therapist())} env={env(clinic)} canEdit today={today} openSignal={0} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add designation' }));
    expect(screen.getByLabelText('Designation')).toBeInTheDocument();
  });

  it('opens when the page asks (Needs attention)', () => {
    const { rerender } = render(<ProfileCard person={person(member('therapist'), therapist())} env={env(clinic)} canEdit today={today} openSignal={0} />);
    expect(screen.queryByLabelText('Designation')).toBeNull();
    rerender(<ProfileCard person={person(member('therapist'), therapist())} env={env(clinic)} canEdit today={today} openSignal={1} />);
    expect(screen.getByLabelText('Designation')).toBeInTheDocument();
  });

  it('a login that does not treat patients has a name only', () => {
    render(<ProfileCard person={person(member('admin'), null)} env={env(clinic)} canEdit today={today} openSignal={0} />);
    expect(screen.queryByText('Registration')).toBeNull();
    edit();
    expect(screen.queryByText('Registration no.')).toBeNull();
  });

  it('shows length of service', () => {
    expect(serviceLength('2025-03-12', '2026-12-17')).toBe('1 yr 9 mo');
    expect(serviceLength('2026-12-10', '2026-12-17')).toBe('');
  });
});

describe('Calendar card', () => {
  it('saves a colour as soon as it is picked, and online booking as soon as it is switched', async () => {
    const t = therapist({ color: '#111111' });
    h.roster = [t];
    render(<CalendarCard therapist={t} name="Dr Linked" env={env(clinic)} />);
    fireEvent.click(screen.getByRole('button', { name: /^Aqua/ }));
    await waitFor(() => expect(h.puts).toHaveLength(1));
    expect(h.puts[0].color).toMatch(/^#/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show in online booking' }));
    await waitFor(() => expect(h.puts).toHaveLength(2));
    expect(h.puts[1]).toMatchObject({ publicBookable: false });
  });
});

describe('Signature', () => {
  it('shows the signature read-only with Remove for an admin and no upload control', async () => {
    const t = therapist({ signaturePath: 'c1/t1-sig.png' });
    const onChanged = vi.fn();
    const { container } = render(<SignatureBlock therapist={t} canRemove onChanged={onChanged} />);
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(screen.getByAltText('Dr Linked signature')).toHaveAttribute('src', 'https://cdn.test/c1/t1-sig.png');
    fireEvent.click(screen.getByRole('button', { name: 'Remove signature' }));
    await waitFor(() => expect(clearSig).toHaveBeenCalledWith(t));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('a manager cannot remove it; no signature says where it is uploaded', () => {
    render(<SignatureBlock therapist={therapist({ signaturePath: 'c1/t1-sig.png' })} canRemove={false} onChanged={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Remove signature' })).toBeNull();
    cleanup();
    render(<SignatureBlock therapist={therapist()} canRemove onChanged={vi.fn()} />);
    expect(screen.getByText(/Not uploaded · they add it under My account/)).toBeInTheDocument();
  });
});

describe('Invite to log in', () => {
  const noLogin = () => person(null, therapist({ userId: null }));

  it('opens on the email box when that is why the page was opened, and says Send invite once it is typed', () => {
    render(<AccessCard startInvite person={noLogin()} env={env(clinic)} extras={extras} isLastAdmin={false} footer={null} />);
    const box = screen.getByLabelText('Email for login');
    expect(box).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'new@x.test' } });
    expect(screen.getByRole('button', { name: 'Send invite' })).toBeInTheDocument();
  });

  it('is also offered beside "No login yet", and not for someone who has a login', () => {
    const { unmount } = render(access(noLogin(), env(clinic)));
    fireEvent.click(screen.getByRole('button', { name: 'Invite to log in' }));
    expect(screen.getByLabelText('Email for login')).toHaveFocus();
    unmount();
    render(<AccessCard startInvite person={person(member('therapist'), therapist())} env={env(clinic)} extras={extras} isLastAdmin={false} footer={null} />);
    expect(screen.queryByLabelText('Email for login')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite to log in' })).toBeNull();
  });
});

describe('making another admin', () => {
  const pickAdmin = (adminCount: number) => {
    render(access(person(member('therapist'), therapist()), env(clinic), { ...extras, adminCount }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'admin' } });
  };
  it('shows a note when the clinic already has three, and still lets it be saved', () => {
    pickAdmin(3);
    expect(screen.getByRole('status')).toHaveTextContent('already has 3 admins');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
  it('says nothing for a second or third admin', () => {
    pickAdmin(2);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('leaving the schedule from the Access card', () => {
  const pick = (value: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });
  afterEach(() => {
    booked.n = 0;
  });

  it('warns with the count when a therapist becomes front desk, and not for other roles', () => {
    booked.n = 3;
    render(access(person(member('therapist'), therapist()), env(clinic)));
    edit();
    expect(screen.queryByText(/will leave the schedule/)).toBeNull();
    pick('front_desk');
    expect(screen.getByText(/Dr Linked will leave the schedule.*3 upcoming appointments: reassign or cancel them/)).toBeInTheDocument();
    pick('admin');
    expect(screen.queryByText(/will leave the schedule/)).toBeNull();
  });

  it('warns without a count when nothing is booked, and says nothing for someone who treats nobody', () => {
    const { unmount } = render(access(person(member('therapist'), therapist()), env(clinic)));
    edit();
    pick('front_desk');
    expect(screen.getByText('Dr Linked will leave the schedule.')).toBeInTheDocument();
    unmount();
    render(access(person(member('admin'), therapist({ active: false })), env(clinic)));
    edit();
    pick('front_desk');
    expect(screen.queryByText(/will leave the schedule/)).toBeNull();
  });
});
