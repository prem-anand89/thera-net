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
  role: 'manager' as 'admin' | 'manager' | 'front_desk' | 'therapist',
};

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));
vi.mock('@/features/hep/hepSignals', () => ({ useHepPainDot: () => false }));

import { MorePage } from './MorePage';

afterEach(cleanup);

describe('MorePage phone navigation', () => {
  it('shows Numbers to a pure Operations Manager and hides HEP and Settings', () => {
    mockPerms = {
      canEditSettings: false,
      canUseExercises: false,
      canViewClinicalNotes: false,
      isAdmin: false,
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
      role: 'manager',
    };
    render(<MorePage />);
    expect(screen.getByRole('link', { name: 'Numbers' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'HEP' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });
});
