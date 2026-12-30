// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { db } from '@/lib/db';

vi.mock('@/lib/supabase', () => ({ getSupabase: () => null }));
import { RemovedFromClinicScreen } from './RemovedFromClinicScreen';

beforeEach(() => db.outbox.clear());
afterEach(cleanup);

it('says which clinic, and offers a new clinic only as a choice', () => {
  const create = vi.fn();
  render(<RemovedFromClinicScreen names={['City Physio']} onCreateClinic={create} />);
  expect(screen.getByRole('heading', { name: 'You no longer have access to City Physio' })).toBeInTheDocument();
  expect(screen.queryByText(/Not sent yet/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Set up my own clinic' }));
  expect(create).toHaveBeenCalled();
});

it('lists what was never sent, and warns that dismissing deletes the only copy', async () => {
  await db.outbox.add({
    table: 'visits', rowId: 'v1', ts: 1, settled: true, error: 'You no longer have access to City Physio, so this was not sent.', errorCode: 'removed_from_clinic',
    mine: { id: 'v1' }, detail: { patientName: 'Asha', visitDate: '2026-12-30', changed: [], isNew: true, text: 'Notes: better' },
  });
  render(<RemovedFromClinicScreen names={['City Physio']} onCreateClinic={vi.fn()} />);
  expect(await screen.findByText('Asha')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download unsynced changes' })).toBeInTheDocument();
  expect(screen.queryByText(/without changing your saved data/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
  expect(await screen.findByText(/holds the only copy. Dismissing deletes it/)).toBeInTheDocument();
});
