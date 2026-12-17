// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

afterEach(cleanup);
import { TeamMemberCard } from './personEditorTestHarness';
import { repos } from '@/services';
import type { Clinic, Therapist } from '@/domain/types';

const memberWrites = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[], client: null as unknown }));

const clearSigMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/services/therapistSignatureService', () => ({
  clearTherapistSignature: (...args: unknown[]) => clearSigMock(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => memberWrites.client,
  publicTherapistPhotoUrl: () => null,
  publicLogoUrl: (p: string | null | undefined) => (p ? `https://cdn.test/${p}` : null),
}));

const clinic: Clinic = {
  id: 'c1',
  name: 'Test Clinic',
  bookingStartHour: 9,
  bookingEndHour: 17,
  closedWeekdays: [0], // Sunday closed
  slotDurationMinutes: 30,
} as Clinic;

describe('TeamMemberCard — Role in the edit form', () => {
  const linked: Therapist = { id: 't1', clinicId: 'c1', name: 'Dr Linked', active: true, userId: 'u1', updatedAt: '' };
  const member = (role: string) => ({
    userId: 'u1',
    email: 'a@b.c',
    role,
    displayName: 'Dr Linked',
    status: 'active',
    invitedAt: null,
    lastSignInAt: null,
    lastActiveAt: null,
  });
  const card = (m: ReturnType<typeof member> | null, membersLoaded: boolean) => (
    <TeamMemberCard
      person={{ key: 'p', therapist: linked, member: m } as never}
      membersLoaded={membersLoaded}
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

  beforeEach(() => {
    memberWrites.updates = [];
    memberWrites.client = {
      from: () => ({
        update: (row: Record<string, unknown>) => {
          memberWrites.updates.push(row);
          return { eq: () => ({ eq: async () => ({ error: null }) }) };
        },
      }),
    };
  });
  afterEach(() => {
    memberWrites.client = null;
  });

  const roleBox = () => screen.queryByRole('combobox', { name: 'Role' });

  it('is hidden while the member list loads, then shows the real role, and saving writes no role', async () => {
    const { rerender } = render(card(null, false));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(roleBox()).toBeNull();

    rerender(card(member('admin'), true));
    expect(roleBox()).toHaveValue('admin');

    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(memberWrites.updates).toHaveLength(1));
    expect(memberWrites.updates[0]).not.toHaveProperty('role');
  });

  it('writes the role only when the admin picks a different one', async () => {
    render(card(member('front_desk'), true));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(roleBox()!, { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(memberWrites.updates).toHaveLength(1));
    expect(memberWrites.updates[0]).toMatchObject({ role: 'admin' });
  });
});

describe('TeamMemberCard — Departments in the edit form (G2)', () => {
  const multiClinic: Clinic = {
    ...clinic,
    careLocations: ['clinic', 'home', 'ward'],
  } as Clinic;

  const linked: Therapist = { id: 't1', clinicId: 'c1', name: 'Dr Linked', active: true, userId: 'u1', updatedAt: '' };
  const member = (role: string, departments?: string[] | null) => ({
    userId: 'u1',
    email: 'a@b.c',
    role,
    displayName: 'Dr Linked',
    departments: departments ?? null,
    status: 'active',
    invitedAt: null,
    lastSignInAt: null,
    lastActiveAt: null,
  });

  const card = (
    c: Clinic,
    m: ReturnType<typeof member> | null,
    t: Therapist | null = linked,
    membersLoaded = true
  ) => (
    <TeamMemberCard
      person={{ key: 'p', therapist: t, member: m } as never}
      membersLoaded={membersLoaded}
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
      clinic={c}
    />
  );

  let therapistPutSpy: MockInstance;

  beforeEach(() => {
    memberWrites.updates = [];
    memberWrites.client = {
      from: () => ({
        update: (row: Record<string, unknown>) => {
          memberWrites.updates.push(row);
          return { eq: () => ({ eq: async () => ({ error: null }) }) };
        },
      }),
    };
    therapistPutSpy = vi.spyOn(repos.therapists, 'put').mockResolvedValue(undefined);
  });

  afterEach(() => {
    memberWrites.client = null;
    therapistPutSpy.mockRestore();
  });

  it('hides the departments field for a one-department clinic', () => {
    render(card(clinic, member('therapist')));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByText('Departments')).toBeNull();
    expect(screen.queryByText('Works in')).toBeNull();
  });

  it('shows "Works in" for a therapist in a multi-department clinic, and saves a subset of departments', async () => {
    render(card(multiClinic, member('therapist')));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Works in')).toBeInTheDocument();

    const opCheckbox = screen.getByRole('checkbox', { name: 'OP' });
    const homeCheckbox = screen.getByRole('checkbox', { name: 'Home' });

    fireEvent.click(opCheckbox);
    fireEvent.click(homeCheckbox);

    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(memberWrites.updates).toHaveLength(1));
    expect(memberWrites.updates[0]).toMatchObject({ departments: ['clinic', 'home'] });
    expect(therapistPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({ careLocations: ['clinic', 'home'] })
    );
  });

  it('saves null when all departments are ticked', async () => {
    render(card(multiClinic, member('therapist')));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const opCheckbox = screen.getByRole('checkbox', { name: 'OP' });
    const homeCheckbox = screen.getByRole('checkbox', { name: 'Home' });
    const ipCheckbox = screen.getByRole('checkbox', { name: 'IP' });

    fireEvent.click(opCheckbox);
    fireEvent.click(homeCheckbox);
    fireEvent.click(ipCheckbox);

    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(memberWrites.updates).toHaveLength(1));
    expect(memberWrites.updates[0]).toMatchObject({ departments: null });
    expect(therapistPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({ careLocations: null })
    );
  });

  it('saves null when no departments are ticked', async () => {
    render(card(multiClinic, member('therapist')));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    // None ticked
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(memberWrites.updates).toHaveLength(1));
    expect(memberWrites.updates[0]).toMatchObject({ departments: null });
    expect(therapistPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({ careLocations: null })
    );
  });

  it('shows "Places" for a non-therapist member (front desk)', () => {
    render(card(multiClinic, member('front_desk'), null));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Places')).toBeInTheDocument();
    expect(screen.queryByText('Works in')).toBeNull();
  });

  it('edits qualification and designation, shows read-only signature with Remove, and offers no signature upload', async () => {
    clearSigMock.mockClear();
    const withSig: Therapist = {
      ...linked,
      qualification: 'BPT',
      designation: 'Physiotherapist',
      signaturePath: 'c1/t1-sig.png',
    };
    render(card(clinic, member('therapist'), withSig));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit team member' });
    // Only the avatar photo file input exists inside the dialog — never a signature upload control
    expect(dialog.querySelectorAll('input[type="file"]')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /upload signature/i })).toBeNull();

    // Read-only signature preview + admin Remove action
    const sigImg = screen.getByAltText('Dr Linked signature');
    expect(sigImg).toHaveAttribute('src', 'https://cdn.test/c1/t1-sig.png');
    fireEvent.click(screen.getByRole('button', { name: 'Remove signature' }));
    await waitFor(() => expect(clearSigMock).toHaveBeenCalledWith(withSig));

    // Qualification & designation save on the therapist row
    fireEvent.change(screen.getByLabelText('Qualification'), { target: { value: 'MPT (Ortho)' } });
    fireEvent.change(screen.getByLabelText('Designation'), { target: { value: 'Senior Physiotherapist' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() =>
      expect(therapistPutSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          qualification: 'MPT (Ortho)',
          designation: 'Senior Physiotherapist',
        }),
      ),
    );
  });
});
