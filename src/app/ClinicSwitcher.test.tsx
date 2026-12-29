// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/lib/db', () => ({ db: { meta: { put: vi.fn() } } }));
vi.mock('@/sync/engine', () => ({ syncEngine: { schedule: vi.fn() } }));
vi.mock('@/components/AddClinicDialog', () => ({ AddClinicDialog: () => <div>Add clinic dialog</div> }));

import { ClinicSwitcher } from './ClinicSwitcher';

const clinic = (id: string, name: string) => ({ id, name }) as Clinic;

describe('ClinicSwitcher (header clinic pill)', () => {
  afterEach(cleanup);

  it('is a static pill with first word and initials for a non-admin with only one clinic', () => {
    render(<ClinicSwitcher clinic={clinic('a', 'Apex Physio')} clinics={[clinic('a', 'Apex Physio')]} logoUrl={null} isAdmin={false} />);
    expect(screen.getByText('Apex')).toBeInTheDocument();
    expect(screen.queryByText('Apex Physio')).not.toBeInTheDocument();
    expect(screen.getByText('AP')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('lets an admin with only one clinic add another', () => {
    render(<ClinicSwitcher clinic={clinic('a', 'Physio Clinic')} clinics={[clinic('a', 'Physio Clinic')]} logoUrl={null} isAdmin />);
    expect(screen.getByText('PC')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clinic: Physio Clinic. Clinic menu' }));
    expect(screen.queryByText('Switch clinic')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Add another clinic/ }));
    expect(screen.getByText('Add clinic dialog')).toBeInTheDocument();
  });

  it('offers Add another clinic inside the dropdown when an admin has multiple clinics', () => {
    const clinics = [clinic('a', 'Apex Physio'), clinic('b', 'Bay Rehab')];
    render(<ClinicSwitcher clinic={clinics[0]} clinics={clinics} logoUrl={null} isAdmin />);
    fireEvent.click(screen.getByRole('button', { name: /Clinic: Apex Physio/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Add another clinic/ }));
    expect(screen.getByText('Add clinic dialog')).toBeInTheDocument();
  });

  it('switches between clinics without offering Add to a non-admin', () => {
    const clinics = [clinic('a', 'Apex Physio'), clinic('b', 'Bay Rehab')];
    render(<ClinicSwitcher clinic={clinics[0]} clinics={clinics} logoUrl="https://x/logo.png" isAdmin={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Switch clinic/ }));
    expect(screen.getByRole('menuitemradio', { name: /Apex Physio/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: /Bay Rehab/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Add another clinic/ })).not.toBeInTheDocument();
  });

  it('keeps shrink-0 on the clinic switcher wrapper so it never compresses to a single letter (F3)', () => {
    const clinics = [clinic('a', 'Evolve Physio'), clinic('b', 'Bay Rehab')];
    render(<ClinicSwitcher clinic={clinics[0]} clinics={clinics} logoUrl={null} isAdmin={false} />);
    const btn = screen.getByRole('button', { name: /Switch clinic/ });
    expect(btn.parentElement?.className).toContain('shrink-0');
    expect(btn.parentElement?.className).not.toContain('sm:shrink');
    const nameSpan = screen.getByText('Evolve');
    expect(nameSpan.className).toContain('truncate');
    expect(nameSpan.className).toContain('max-w-[8rem]');
  });
});
