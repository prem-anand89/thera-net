// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', clinicalDocsEnabled: true }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [{ id: 't1', userId: 'u1', active: true, qualification: 'BPT' }] }));
vi.mock('@/services', () => ({ repos: { therapists: { list: vi.fn() } } }));

import { ProfileGapsCard } from './ProfileGapsCard';

describe('ProfileGapsCard', () => {
  beforeEach(() => localStorage.clear());
  it('names what is missing and hides for a while on Not now', () => {
    render(<ProfileGapsCard />);
    expect(screen.getByTestId('profile-gaps-card').textContent).toContain('your signature and your registration number');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('profile-gaps-card')).toBeNull();
  });
});
