// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ download: vi.fn(async () => undefined), sync: vi.fn(async () => undefined), restore: vi.fn() }));
vi.mock('@/services', () => ({ backupService: { downloadBackup: h.download, restoreBundle: h.restore } }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/sync/engine', () => ({ syncEngine: { syncAndWait: h.sync } }));
import { db } from '@/lib/db';
import { syncStatus } from '@/sync/status';
import { DataBackup } from './DataSections';

const upToDate = { online: true, lastSyncAt: 1, lastSuccessAt: 1, error: null };

describe('Data backup card', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await db.outbox.clear();
    syncStatus.set(upToDate);
  });
  afterEach(cleanup);

  it('says what is in the file, notes too, and what is not', () => {
    render(<DataBackup />);
    expect(screen.getByText('In the file').nextSibling).toHaveTextContent(/^Patients, appointments, .*clinical notes.*patient advances/);
    expect(screen.getByText('Not in the file').nextSibling).toHaveTextContent(/consent forms.*attendance and leave/);
  });

  it('exports straight away when the device is up to date', async () => {
    render(<DataBackup />);
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('warns about unsynced changes first; Sync first exports once they are sent', async () => {
    await db.outbox.add({ table: 'patients', rowId: 'p1', ts: 1 });
    h.sync.mockImplementation(async () => void (await db.outbox.clear()));
    render(<DataBackup />);
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('1 change on this device');
    expect(h.download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sync first' }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps warning when the sync did not fix it, and Export anyway still works', async () => {
    syncStatus.set({ ...upToDate, error: 'x' });
    render(<DataBackup />);
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sync first' }));
    await waitFor(() => expect(h.sync).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export anyway' })).toBeEnabled());
    expect(h.download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Export anyway' }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  });
});
