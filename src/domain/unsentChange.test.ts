import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
import { changedFields, unsentText, whyNotSent } from './unsentChange';

const base = { treatmentNotes: null, condition: 'Knee pain', treatmentIds: [], actualBillPaise: 50000, clinicSharePaise: 1 };

describe('what a refused change was about', () => {
  it('names the changed fields in the words of the form and leaves out what the app fills in', () => {
    expect(changedFields('visits', { ...base, treatmentNotes: 'Better', actualBillPaise: 40000, clinicSharePaise: 2, condition: 'Knee pain' }, base)).toEqual(['Notes', 'Amount']);
  });
  it('an empty text and a missing one are the same', () => {
    expect(changedFields('patients', { email: '' }, { email: null })).toEqual([]);
  });
  it('says nothing for a new row or an unknown one', () => {
    expect(changedFields('visits', base, null)).toEqual([]);
    expect(changedFields('visits', base, undefined)).toEqual([]);
  });
  it('gives back only what was typed here, ready to paste', () => {
    expect(unsentText('visits', { ...base, treatmentNotes: ' Better \nWalks 20 min', treatmentIds: ['a'] }, base, ['Taping'])).toBe('Notes: Better \nWalks 20 min\nTreatments: Taping');
    expect(unsentText('visits', { ...base, actualBillPaise: 1 }, base)).toBeNull();
    expect(unsentText('patients', { name: 'Anita Roy', phone: '99', age: 30 }, null)).toBe('Name: Anita Roy\nPhone: 99');
    expect(unsentText('consultation_notes', { notesText: 'Session went well' }, undefined)).toBe('Session went well');
    expect(unsentText('payments', { amountPaise: 1 }, undefined)).toBeNull();
  });
});

describe('why it is still here', () => {
  const plain = (error: string, errorCode = 'P0001') => whyNotSent({ error, errorCode });
  it('every refusal of ours has its own words, never "Something went wrong"', () => {
    expect(plain('This package already has 6 of 6 sessions logged -- nothing left to add.')).toMatch(/no sessions left/);
    expect(plain("This payment (paise: 5) would draw down more than the advance's remaining balance (paise: 1 of 2 already used).")).toMatch(/more of the patient's advance than is left/);
    expect(plain("this clinic's plan is read-only -- new patients cannot be added until payment resumes")).toMatch(/sent once payment resumes/);
    expect(plain("this clinic's plan is read-only -- new visits cannot be added until payment resumes")).toMatch(/sent once payment resumes/);
    expect(plain("this clinic's plan allows 60 visits/month, and the buffer above that is also used up -- upgrade to log more")).toMatch(/all of its visits for that month/);
    expect(plain('This visit is on an invoice; its services are frozen.', '42501')).toMatch(/already billed/);
    expect(plain('insert violates foreign key constraint', '23503')).toMatch(/waiting for another change/);
  });
});
