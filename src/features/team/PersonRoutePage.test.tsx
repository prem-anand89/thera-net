// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const perms = vi.fn();
const navigateTo = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Navigate: (props: { to: string }) => {
    navigateTo(props.to);
    return null;
  },
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/features/settings/TeamSection', () => ({
  Therapists: (p: { canAdmin?: boolean; person?: { kind: string; id: string } }) => <p>PAGE {p.person?.kind}:{p.person?.id}:{p.canAdmin ? 'admin' : 'manager'}</p>,
}));

import { PersonRoutePage } from './PersonRoutePage';

beforeEach(() => {
  perms.mockReset();
  navigateTo.mockReset();
});
afterEach(cleanup);

describe('PersonRoutePage guard', () => {
  it('lets any admin in, on any plan', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    render(<PersonRoutePage kind="therapist" id="t1" />);
    expect(screen.getByText('PAGE therapist:t1:admin')).toBeTruthy();
  });
  it('lets a manager with HR on in, read-only', () => {
    perms.mockReturnValue({ canManageHr: true, isAdmin: false, role: 'manager', entitlementsLoading: false });
    render(<PersonRoutePage kind="staff" id="s1" />);
    expect(screen.getByText('PAGE staff:s1:manager')).toBeTruthy();
  });
  it('sends a manager without HR, front desk and therapists to the Workspace', () => {
    for (const role of ['manager', 'front_desk', 'therapist']) {
      perms.mockReturnValue({ canManageHr: false, isAdmin: false, role, entitlementsLoading: false });
      render(<PersonRoutePage kind="login" id="u1" />);
      expect(navigateTo).toHaveBeenCalledWith('/workspace');
      cleanup();
      navigateTo.mockReset();
    }
  });
  it('shows nothing while the role is loading', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: false, role: 'unknown', entitlementsLoading: true });
    const { container } = render(<PersonRoutePage kind="login" id="u1" />);
    expect(container.innerHTML).toBe('');
    expect(navigateTo).not.toHaveBeenCalled();
  });
});
