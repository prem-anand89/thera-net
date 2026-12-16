import { describe, expect, it } from 'vitest';
import { canRemoveMistakenLog, visitPermissions } from './visitPermissions';

const base = { isAdmin: false, isFrontDesk: false, myTherapistId: 'me', visitTherapistId: 'me', invoiced: false };

describe('visitPermissions', () => {
  it('front desk and manager see Edit on a saved visit but not Delete', () => {
    const p = visitPermissions({ ...base, isFrontDesk: true, myTherapistId: undefined, visitTherapistId: 't9' });
    expect(p).toMatchObject({ canModify: true, canDelete: false });
    const m = visitPermissions({ ...base, isManager: true, myTherapistId: undefined, visitTherapistId: 't9' });
    expect(m).toMatchObject({ canModify: true, canDelete: false });
  });
  it('assisting therapist sees no Edit', () => {
    const p = visitPermissions({ ...base, visitTherapistId: 'someone-else' });
    expect(p).toMatchObject({ canModify: false, canDelete: false });
  });
  it('primary therapist edits and deletes their own uninvoiced visit', () => {
    expect(visitPermissions(base)).toMatchObject({ canModify: true, canDelete: true });
    expect(visitPermissions({ ...base, invoiced: true })).toMatchObject({ canModify: true, canDelete: false });
  });
  it('admin does everything until the visit is invoiced', () => {
    const a = { ...base, isAdmin: true, myTherapistId: undefined, visitTherapistId: 't9' };
    expect(visitPermissions(a)).toMatchObject({ canModify: true, canDelete: true });
    expect(visitPermissions({ ...a, invoiced: true }).canDelete).toBe(false);
  });
  it('an unlinked login is never "own"', () => {
    expect(visitPermissions({ ...base, myTherapistId: undefined, visitTherapistId: '' }).canModify).toBe(false);
  });
});

describe('canRemoveMistakenLog', () => {
  const ok = {
    userId: 'u1',
    createdBy: 'u1',
    visitDate: '2026-12-16',
    today: '2026-12-16',
    invoiced: false,
    collectedPaise: 0,
    hasCompletedNote: false,
  };
  it('allows the creator, same day, nothing recorded yet', () => {
    expect(canRemoveMistakenLog(ok)).toBe(true);
  });
  it.each([
    ['someone else logged it', { createdBy: 'u2' }],
    ['not signed in', { userId: null }],
    ['another day', { visitDate: '2026-12-15' }],
    ['invoiced', { invoiced: true }],
    ['a payment is recorded', { collectedPaise: 100 }],
    ['a note is completed', { hasCompletedNote: true }],
  ])('refuses when %s', (_label, patch) => {
    expect(canRemoveMistakenLog({ ...ok, ...patch })).toBe(false);
  });
});
