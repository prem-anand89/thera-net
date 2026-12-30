// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { OutboxEntry } from '@/lib/db';

const back = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/sync/engine', () => ({ syncEngine: { schedule: vi.fn() } }));
vi.mock('@/sync/mergeWaiting', () => ({ putMyVersionBack: back }));
import { UnsentItem } from './UnsentItem';

afterEach(cleanup);
const entry = {
  seq: 4, table: 'visits', rowId: 'v1', ts: 1, settled: true, errorCode: 'edited_elsewhere', error: 'Someone else changed this at the same time.',
  detail: { patientName: 'Asha', visitDate: '2026-12-30', changed: ['Notes'], isNew: false, text: 'Notes: Mine' },
  conflict: [{ label: 'Notes', mine: 'Mine', theirs: 'Theirs' }], conflictValues: { treatmentNotes: 'Mine' },
} as OutboxEntry;

it('shows both versions and puts yours back on request', () => {
  render(<ul><UnsentItem entry={entry} onDiscard={vi.fn()} /></ul>);
  expect(screen.getByText('Saved: Theirs')).toBeInTheDocument();
  expect(screen.getByText('Yours: Mine')).toBeInTheDocument();
  expect(screen.queryByText(/won't succeed/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Use mine instead' }));
  expect(back).toHaveBeenCalledWith(entry);
});

it('an amount can only be changed on the visit itself', () => {
  render(<ul><UnsentItem entry={{ ...entry, conflictValues: undefined }} onDiscard={vi.fn()} /></ul>);
  expect(screen.queryByRole('button', { name: 'Use mine instead' })).toBeNull();
});
