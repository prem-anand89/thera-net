import { describe, expect, it } from 'vitest';
import type { TodayVisitRow } from '@/services/dashboardService';
import { buildToCollect } from './toCollect';

function row(over: Partial<TodayVisitRow>): TodayVisitRow {
  return {
    visitId: 'v1',
    patientId: 'p1',
    patientName: 'Asha',
    mrno: 'A-1',
    age: null,
    sex: null,
    condition: 'Back pain',
    phone: null,
    therapistId: 't1',
    therapistName: 'Dr Rao',
    location: 'clinic',
    serviceName: 'Physio',
    treatmentNotes: 'secret',
    treatmentIds: [],
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    billPaise: 50000,
    invoiceId: null,
    paymentState: 'uninvoiced',
    sharedTherapistId: null,
    sharedPct: null,
    sharedTherapistName: null,
    needsNote: false,
    consultationNoteId: null,
    collectedPaise: 0,
    issuedAt: null,
    ...over,
  } as TodayVisitRow;
}

describe('buildToCollect', () => {
  it('lists an unpaid outpatient visit with no appointment needed', () => {
    const [r] = buildToCollect([row({})]);
    expect(r).toMatchObject({ visitId: 'v1', duePaise: 50000 });
  });
  it('treats a missing location as outpatient', () => {
    expect(buildToCollect([row({ location: null })])).toHaveLength(1);
    expect(buildToCollect([row({ location: undefined })])).toHaveLength(1);
  });
  it('leaves ward and home visits off', () => {
    expect(buildToCollect([row({ location: 'ward' }), row({ visitId: 'v2', location: 'home' })])).toHaveLength(0);
  });
  it('keeps the remainder of a partial payment, including a partner part', () => {
    const [r] = buildToCollect([
      row({ paymentState: 'partially_collected', collectedPaise: 20000, partnerCollectedPaise: 10000 }),
    ]);
    expect(r.duePaise).toBe(30000);
    expect(r.partnerCollectedPaise).toBe(10000);
  });
  it('drops paid, fully partner-collected and zero-bill visits', () => {
    expect(
      buildToCollect([
        row({ paymentState: 'paid' }),
        row({ visitId: 'v2', paymentState: 'collected_no_receipt', collectedPaise: 50000, partnerCollectedPaise: 50000 }),
        row({ visitId: 'v3', paymentState: 'zero_session', billPaise: 0 }),
      ])
    ).toHaveLength(0);
  });
  it('carries the note about the payment, and nothing for a blank one', () => {
    expect(buildToCollect([row({ paymentNote: ' will pay Monday ' })])[0].paymentNote).toBe('will pay Monday');
    expect(buildToCollect([row({ paymentNote: '  ' })])[0].paymentNote).toBeNull();
  });
  it('carries no clinical fields', () => {
    const [r] = buildToCollect([row({})]);
    expect(Object.keys(r)).not.toContain('condition');
    expect(Object.keys(r)).not.toContain('treatmentNotes');
  });
});
