// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import type { Clinic } from '@/domain/types';

let assignments: unknown[] | undefined = [];
type Count = number | 'failed' | null;
let leave: Count = 0;
let clock: Count = 0;
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (q: () => unknown) => q() }));
vi.mock('@/services', () => ({
  bookingService: {},
  repos: { therapists: { list: () => [] }, shiftTemplates: { list: () => [] }, therapistShiftAssignments: { listByClinic: () => assignments } },
}));
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: () => [] }));
vi.mock('@/features/settings/PendingShiftRequestsStrip', () => ({ PendingShiftRequestsStrip: ({ requests }: { requests: unknown[] }) => <p>SHIFTS {requests.length}</p> }));
vi.mock('./LeaveApprovals', () => ({
  LeaveApprovals: ({ onCount }: { onCount: (n: number | 'failed') => void }) => {
    useEffect(() => void (leave !== null && onCount(leave)), [onCount]);
    return <p>LEAVE PART</p>;
  },
}));
vi.mock('./AttendanceApprovals', () => ({
  AttendanceApprovals: ({ onCount }: { onCount: (n: number | 'failed') => void }) => {
    useEffect(() => void (clock !== null && onCount(clock)), [onCount]);
    return <p>CLOCK PART</p>;
  },
}));

import { ApprovalsPanel, ApprovalsSide } from './ApprovalsPanel';

const clinic = { id: 'c1' } as Clinic;
const EMPTY = 'Nothing is waiting for you.';
beforeEach(() => {
  assignments = [];
  leave = 0;
  clock = 0;
});
afterEach(cleanup);

describe('ApprovalsPanel', () => {
  it('says so when nothing waits', () => {
    render(<ApprovalsPanel clinic={clinic} hr onClose={vi.fn()} />);
    expect(screen.getByText(EMPTY)).toBeTruthy();
  });

  it('does not say so while a part is still being read, or when something waits', () => {
    clock = null;
    const { unmount } = render(<ApprovalsPanel clinic={clinic} hr onClose={vi.fn()} />);
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(screen.getByLabelText('Loading approvals')).toBeTruthy();
    unmount();
    clock = 2;
    render(<ApprovalsPanel clinic={clinic} hr onClose={vi.fn()} />);
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('does not say so when a part could not be read', () => {
    leave = 'failed';
    render(<ApprovalsPanel clinic={clinic} hr onClose={vi.fn()} />);
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(screen.queryByLabelText('Loading approvals')).toBeNull();
  });

  it('without HR shows shift requests only, and only the ones still waiting', () => {
    assignments = [{ id: 'a', status: 'pending' }, { id: 'b', status: 'approved' }];
    render(<ApprovalsPanel clinic={clinic} hr={false} onClose={vi.fn()} />);
    expect(screen.queryByText('LEAVE PART')).toBeNull();
    expect(screen.queryByText('CLOCK PART')).toBeNull();
    expect(screen.getByText('SHIFTS 1')).toBeTruthy();
  });

  it('closes from the ✕ and from Escape', () => {
    const onClose = vi.fn();
    render(<ApprovalsPanel clinic={clinic} hr onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('ApprovalsSide', () => {
  const side = (onEmpty = vi.fn(), onHide = vi.fn()) => {
    render(<ApprovalsSide clinic={clinic} hr count={2} onEmpty={onEmpty} onHide={onHide} />);
    return { onEmpty, onHide };
  };

  it('is part of the page (no dialog, no focus taken) and can be hidden', () => {
    leave = 2;
    const { onEmpty, onHide } = side();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(onEmpty).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide approvals' }));
    expect(onHide).toHaveBeenCalled();
  });

  it('reports empty only when everything was read and nothing waits', () => {
    leave = 'failed';
    const first = side();
    expect(first.onEmpty).not.toHaveBeenCalled();
    cleanup();
    leave = 0;
    expect(side().onEmpty).toHaveBeenCalled();
  });
});
