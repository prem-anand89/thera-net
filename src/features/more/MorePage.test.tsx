// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

let mockPerms = {
  canEditSettings: false,
  canUseExercises: false,
  canViewClinicalNotes: false,
  isAdmin: false,
  canManageHr: false,
  role: 'manager' as 'admin' | 'manager' | 'front_desk' | 'therapist',
};

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));
vi.mock('@/features/hep/hepSignals', () => ({ useHepPainDot: () => false }));
let mockPending = 0;
vi.mock('@/features/leave/useTeamLeaveNav', () => ({ useTeamLeaveNav: () => ({ show: true, pending: mockPending, waiting: 0, total: mockPending }) }));

import { MorePage } from './MorePage';

afterEach(cleanup);

describe('MorePage phone navigation', () => {
  it('shows Numbers to a pure Operations Manager and hides HEP and Settings', () => {
    mockPerms = {
      canEditSettings: false,
      canUseExercises: false,
      canViewClinicalNotes: false,
      isAdmin: false,
      canManageHr: false,
      role: 'manager',
    };
    render(<MorePage />);
    expect(screen.getByRole('link', { name: 'Patients' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Numbers' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'HEP' })).not.toBeInTheDocument();
    expect(screen.queryByText('HEP')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('shows Numbers and HEP to a Clinical Manager', () => {
    mockPerms = {
      canEditSettings: false,
      canUseExercises: true,
      canViewClinicalNotes: true,
      isAdmin: false,
      canManageHr: false,
      role: 'manager',
    };
    render(<MorePage />);
    expect(screen.getByRole('link', { name: 'Numbers' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'HEP' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('shows the Team row with the waiting leave count to a manager with HR on, and to an admin without HR', () => {
    mockPending = 3;
    mockPerms = { canEditSettings: false, canUseExercises: false, canViewClinicalNotes: false, isAdmin: false, canManageHr: true, role: 'manager' };
    const { unmount } = render(<MorePage />);
    expect(screen.getByRole('link', { name: /Team/ })).toHaveTextContent('3');
    unmount();
    mockPending = 0;
    mockPerms = { canEditSettings: true, canUseExercises: false, canViewClinicalNotes: false, isAdmin: true, canManageHr: false, role: 'admin' };
    render(<MorePage />);
    expect(screen.getByRole('link', { name: 'Team' })).toBeInTheDocument();
  });

  it('shows no Team row to a manager without HR', () => {
    mockPerms = { canEditSettings: false, canUseExercises: false, canViewClinicalNotes: false, isAdmin: false, canManageHr: false, role: 'manager' };
    render(<MorePage />);
    expect(screen.queryByRole('link', { name: /Team/ })).not.toBeInTheDocument();
  });
});
