// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AddTeamMemberForm } from './TeamSection';

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => null,
  publicTherapistPhotoUrl: () => null,
  publicLogoUrl: () => null,
}));

afterEach(cleanup);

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
