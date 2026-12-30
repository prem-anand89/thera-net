// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sync: vi.fn(async () => undefined) }));
vi.mock('@/services', () => ({ backupService: {}, repos: { clinics: { list: async () => [] } } }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }), useSetClinic: () => vi.fn() }));
vi.mock('@/sync/engine', () => ({ syncEngine: { syncAndWait: h.sync } }));
import { db } from '@/lib/db';
import { DangerZone } from './DataSections';

const clear = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Reset local cache on this device' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Clear local data' }));
};

describe('Reset local cache', () => {
  let wipe: { mockRestore: () => void };
  beforeEach(async () => {
    h.sync.mockReset().mockResolvedValue(undefined);
    await db.outbox.clear();
    // Never settles: the page would reload here, which jsdom cannot do.
    wipe = vi.spyOn(db, 'delete').mockReturnValue(new Promise(() => {}) as never);
  });
  afterEach(() => {
    cleanup();
    wipe.mockRestore();
  });

  it('sends what is waiting first, then clears', async () => {
    await db.outbox.add({ table: 'visits', rowId: 'v1', ts: 1 });
    h.sync.mockImplementation(async () => void (await db.outbox.clear()));
    render(<DangerZone />);
    await clear();
    await waitFor(() => expect(wipe).toHaveBeenCalledTimes(1));
    expect(h.sync).toHaveBeenCalledTimes(1);
  });

  it('stops and says how many would be lost when they cannot be sent', async () => {
    await db.outbox.bulkAdd([{ table: 'visits', rowId: 'v1', ts: 1 }, { table: 'visits', rowId: 'v1', ts: 2 }, { table: 'patients', rowId: 'p1', ts: 3 }]);
    render(<DangerZone />);
    await clear();
    expect(await screen.findByText('2 changes have not been sent')).toBeInTheDocument();
    expect(wipe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my changes' }));
    expect(await db.outbox.count()).toBe(3);
    expect(wipe).not.toHaveBeenCalled();
  });

  it('the message has real line breaks, not the characters "\\n"', async () => {
    render(<DangerZone />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset local cache on this device' }));
    expect((await screen.findByRole('dialog')).textContent).not.toContain('\\n');
  });
});
