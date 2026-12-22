// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { OutboxEntry } from '@/lib/db';

let mockFailedOutbox: OutboxEntry[] = [];

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => mockFailedOutbox }));
vi.mock('@/lib/db', () => ({ db: { outbox: {} } }));
vi.mock('@/sync/engine', () => ({ NETWORK_UNREACHABLE: 'Network unreachable', syncEngine: { schedule: vi.fn(), discard: vi.fn() } }));

import { SyncBadge, SyncStatusBanners } from './SyncBadge';
import { syncStatus } from '@/sync/status';

describe('SyncBadge truthfulness', () => {
  beforeEach(() => {
    mockFailedOutbox = [];
    syncStatus.set({ online: true, pending: 0, syncing: false, error: null, lastSuccessAt: Date.now() - 60_000 });
  });
  afterEach(() => {
    cleanup();
    syncStatus.reset();
  });

  it('says Synced right after a successful sync', () => {
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: 'Sync: Synced' })).toBeInTheDocument();
  });

  it('stays a dot (does not widen) while syncing or with changes pending, so the header never moves', () => {
    act(() => syncStatus.set({ syncing: true, pending: 3 }));
    render(<SyncBadge />);
    const btn = screen.getByRole('button', { name: 'Sync: Syncing…' });
    expect(btn).toHaveAttribute('data-sync-expanded', 'false');
  });

  it('widens with text when offline or after a failure', () => {
    act(() => syncStatus.set({ online: false }));
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: 'Sync: Offline' })).toHaveAttribute('data-sync-expanded', 'true');
  });

  it('does not say Synced when the last sync is over 30 minutes old', () => {
    act(() => syncStatus.set({ lastSuccessAt: Date.now() - 45 * 60_000 }));
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: 'Sync: Not synced recently' })).toBeInTheDocument();
  });

  it('says Sync issue (not Synced) when the last attempt errored', () => {
    act(() => syncStatus.set({ error: 'boom' }));
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: 'Sync: Sync issue' })).toBeInTheDocument();
  });

  it('offline banner mentions all changes, not just visits', () => {
    act(() => syncStatus.set({ online: false }));
    render(<SyncStatusBanners />);
    expect(screen.getByText(/Your changes save on this device and sync when you're back online/)).toBeInTheDocument();
  });

  it("says Can't reach the server for a network failure while online", () => {
    act(() => syncStatus.set({ error: 'Network unreachable' }));
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: "Sync: Can't reach the server" })).toBeInTheDocument();
  });

  it('does not say Synced for a device that never completed a sync', () => {
    vi.useFakeTimers({ now: Date.now() + 5 * 60 * 1000 });
    act(() => syncStatus.set({ lastSuccessAt: undefined }));
    render(<SyncBadge />);
    expect(screen.getByRole('button', { name: 'Sync: Not synced yet' })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('hides "Try again" when all failed outbox entries are permanent, shows "See details" and "Dismiss notice"', () => {
    mockFailedOutbox = [
      {
        seq: 1,
        table: 'consultation_notes',
        rowId: 'n1',
        op: 'upsert',
        ts: 1,
        error: 'new row violates row-level security policy',
        errorCode: '42501',
      } as OutboxEntry,
    ];
    const { unmount } = render(<SyncBadge />);
    fireEvent.click(screen.getByRole('button', { name: /Sync:/ }));

    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Dismiss notice' })).toBeInTheDocument();
    expect(
      screen.getByText('Clears this notice without changing your saved data.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'See details' }));
    expect(screen.getByText(/42501: new row violates row-level security policy/)).toBeInTheDocument();
    unmount();

    // SyncStatusBanners also hides Try again when all failures are permanent
    render(<SyncStatusBanners />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps "Try again" when permanent and retryable failures are mixed (A3)', () => {
    mockFailedOutbox = [
      {
        seq: 1,
        table: 'consultation_notes',
        rowId: 'n1',
        op: 'upsert',
        ts: 1,
        error: 'new row violates row-level security policy',
        errorCode: '42501',
      } as OutboxEntry,
      {
        seq: 2,
        table: 'visits',
        rowId: 'v1',
        op: 'upsert',
        ts: 2,
        error: 'Failed to fetch',
      } as OutboxEntry,
    ];
    const { unmount } = render(<SyncBadge />);
    fireEvent.click(screen.getByRole('button', { name: /Sync:/ }));

    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText(/won't succeed by retrying/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss notice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard this change' })).toBeInTheDocument();
    unmount();

    render(<SyncStatusBanners />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
