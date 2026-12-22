// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AddTeamMemberForm } from './TeamSection';

const sb = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => sb.client,
  publicTherapistPhotoUrl: () => null,
  publicLogoUrl: () => null,
}));

afterEach(() => {
  cleanup();
  sb.client = null;
});

describe('"Treats patients" wording', () => {
  it('the Add form asks only for an admin login', () => {
    render(<AddTeamMemberForm clinicId="c1" onAdded={vi.fn()} />);
    expect(screen.queryByRole('checkbox', { name: /Treats patients/ })).toBeNull();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'admin' } });
    expect(screen.getByRole('checkbox', { name: /Treats patients/ })).not.toBeChecked();
    expect(screen.getByText('Appears in the schedule and can be chosen on visits.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'front_desk' } });
    expect(screen.queryByRole('checkbox', { name: /Treats patients/ })).toBeNull();
  });
});

describe('the "+ Add staff" choices', () => {
  it('Therapist: no role choice, the login is optional, Treats patients is not asked', () => {
    render(<AddTeamMemberForm clinicId="c1" onAdded={vi.fn()} kind="therapist" />);
    expect(screen.getByText('Add therapist', { selector: 'h4' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Invite them to log in/ })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Treats patients/ })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Invite them to log in/ }));
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('Admin or manager: always a login, a role of Admin (Manager only on Clinic+), Treats patients off, and the tracking tick only when HR is on', () => {
    const { rerender } = render(<AddTeamMemberForm clinicId="c1" onAdded={vi.fn()} kind="leader" />);
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Therapist' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Manager' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Treats patients/ })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Track their hours, leave and pay/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /log in/ })).toBeNull();
    rerender(<AddTeamMemberForm clinicId="c1" onAdded={vi.fn()} kind="leader" canAddManager canTrack />);
    expect(screen.getByRole('checkbox', { name: /Track their hours, leave and pay/ })).not.toBeChecked();
    expect(screen.getByRole('option', { name: 'Manager' })).toBeInTheDocument();
  });

  it('Shared desk login: an email and a name for the desk, no role, no Treats patients, and it says it is not a person', () => {
    render(<AddTeamMemberForm clinicId="c1" onAdded={vi.fn()} kind="desk" />);
    expect(screen.getByText('Add shared desk login', { selector: 'h4' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name for the desk')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/an account, not a person/)).toBeInTheDocument();
  });

  it('when the invite goes out but marking it shared cannot finish, it says the invite was sent and offers only Done', async () => {
    sb.client = {
      functions: { invoke: vi.fn().mockResolvedValue({ data: { success: true }, error: null }) },
      rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    const onAdded = vi.fn();
    render(<AddTeamMemberForm clinicId="c1" onAdded={onAdded} kind="desk" />);
    fireEvent.change(screen.getByLabelText('Name for the desk'), { target: { value: 'Front desk' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'desk@clinic.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add desk login' }));
    expect(await screen.findByTestId('sent-but-incomplete')).toHaveTextContent(/The invite was sent, but .*Shared desk login/);
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Add desk login' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onAdded).toHaveBeenCalledWith({ name: 'Front desk', role: 'front_desk' });
  });
});
