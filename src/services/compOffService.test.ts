import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn();
vi.mock('./deskService', async (orig) => {
  const real = await orig<typeof import('./deskService')>();
  return { ...real, call: (...a: unknown[]) => call(...a), needOnline: () => undefined };
});

import { compOffService } from './compOffService';

beforeEach(() => call.mockReset());

describe('compOffService', () => {
  it('candidates camel-cases the rows and drops an unknown kind', async () => {
    call.mockResolvedValue([
      { session_id: 's1', kind: 'staff', person_id: 'p1', name: 'Asha', work_date: '2026-12-20', hours: '5.17', started_at: 'a', ended_at: 'b' },
      { session_id: 's2', kind: 'other', person_id: 'p2', name: 'X', work_date: '2026-12-20', hours: 1, started_at: 'a', ended_at: 'b' },
    ]);
    const r = await compOffService.candidates('c1');
    expect(call).toHaveBeenCalledWith('comp_off_candidates', { p_clinic: 'c1' });
    expect(r).toEqual([{ sessionId: 's1', kind: 'staff', personId: 'p1', name: 'Asha', workDate: '2026-12-20', hours: 5.17, startedAt: 'a', endedAt: 'b' }]);
  });

  it('decide sends the exact args, null amount when declining, and trims the note', async () => {
    call.mockResolvedValue({ credit_id: 'k1', status: 'approved', expires_on: '2027-03-20' });
    expect(await compOffService.decide('s1', true, 0.5)).toEqual({ creditId: 'k1', status: 'approved', expiresOn: '2027-03-20' });
    expect(call).toHaveBeenLastCalledWith('comp_off_decide', { p_session: 's1', p_approve: true, p_amount: 0.5, p_note: null });
    call.mockResolvedValue({ credit_id: 'k2', status: 'declined', expires_on: null });
    await compOffService.decide('s2', false, 1, '  not worked  ');
    expect(call).toHaveBeenLastCalledWith('comp_off_decide', { p_session: 's2', p_approve: false, p_amount: null, p_note: 'not worked' });
  });

  it('decide throws the server message for a returned error', async () => {
    call.mockResolvedValue({ error: 'This day has already been decided.' });
    await expect(compOffService.decide('s1', true, 1)).rejects.toThrow('This day has already been decided.');
  });

  it('balances', async () => {
    call.mockResolvedValue([{ kind: 'therapist', person_id: 't1', name: 'Sama', available: '1.5', expiring_on: '2027-03-12', expiring_amount: '0.5' }]);
    expect(await compOffService.balances('c1')).toEqual([{ kind: 'therapist', personId: 't1', name: 'Sama', available: 1.5, expiringOn: '2027-03-12', expiringAmount: 0.5 }]);
    expect(call).toHaveBeenCalledWith('comp_off_balances', { p_clinic: 'c1' });
  });

  const payload = {
    available: 1.5,
    expiring_next: { date: '2027-03-12', amount: 0.5 },
    credits: [{ id: 'k1', session_id: 's1', work_date: '2026-12-20', status: 'approved', amount: 1, remaining: 0.5, expires_on: '2027-03-12', expired: false, reviewNeeded: false, note: null, decided_by_name: 'Admin', decided_at: 'z' }],
    uses: [{ request_id: 'r1', status: 'approved', start_date: '2027-01-04', end_date: '2027-01-04', days: 0.5, day_list: [{ date: '2027-01-04', part: 'am' }], created_at: 'y' }],
  };
  const expected = {
    available: 1.5,
    expiringNext: { date: '2027-03-12', amount: 0.5 },
    credits: [{ id: 'k1', sessionId: 's1', workDate: '2026-12-20', status: 'approved', amount: 1, remaining: 0.5, expiresOn: '2027-03-12', expired: false, reviewNeeded: false, note: null, decidedByName: 'Admin', decidedAt: 'z' }],
    uses: [{ requestId: 'r1', status: 'approved', startDate: '2027-01-04', endDate: '2027-01-04', days: 0.5, dayList: [{ date: '2027-01-04', part: 'am' }], createdAt: 'y' }],
  };

  it('mine and ledger share one camel-cased shape', async () => {
    call.mockResolvedValue(payload);
    expect(await compOffService.mine('c1')).toEqual(expected);
    expect(call).toHaveBeenLastCalledWith('my_comp_off', { p_clinic: 'c1' });
    expect(await compOffService.ledger('c1', { therapistId: 't1' })).toEqual(expected);
    expect(call).toHaveBeenLastCalledWith('comp_off_ledger', { p_clinic: 'c1', p_therapist: 't1', p_staff: null });
    await compOffService.ledger('c1', { staffId: 'st1' });
    expect(call).toHaveBeenLastCalledWith('comp_off_ledger', { p_clinic: 'c1', p_therapist: null, p_staff: 'st1' });
  });

  it('an empty or null answer gives zero and empty lists', async () => {
    call.mockResolvedValue(null);
    expect(await compOffService.mine('c1')).toEqual({ available: 0, expiringNext: null, credits: [], uses: [] });
  });

  it('reviewList camel-cases the rows', async () => {
    call.mockResolvedValue([{ credit_id: 'k1', kind: 'therapist', person_id: 't1', name: 'Sama', work_date: '2026-12-20', amount: '1.0', remaining: '0.5', started_at: 'a', ended_at: null }]);
    expect(await compOffService.reviewList('c1')).toEqual([{ creditId: 'k1', kind: 'therapist', personId: 't1', name: 'Sama', workDate: '2026-12-20', amount: 1, remaining: 0.5, startedAt: 'a', endedAt: null }]);
    expect(call).toHaveBeenCalledWith('comp_off_review_list', { p_clinic: 'c1' });
  });

  it('revoke and keep send the credit and throw a returned error', async () => {
    call.mockResolvedValue({ credit_id: 'k1', status: 'revoked' });
    await compOffService.revoke('k1', '  by mistake ');
    expect(call).toHaveBeenLastCalledWith('comp_off_revoke', { p_credit: 'k1', p_note: 'by mistake' });
    call.mockResolvedValue({ error: 'Part of this credit is already used on leave. Keep it, or cancel that leave first.' });
    await expect(compOffService.revoke('k1')).rejects.toThrow('already used on leave');
    call.mockResolvedValue({ credit_id: 'k1' });
    await compOffService.keep('k1');
    expect(call).toHaveBeenLastCalledWith('comp_off_keep', { p_credit: 'k1' });
  });
});
