import { describe, expect, it } from 'vitest';
import { cameBackState } from './cameBack';
import { referralStats } from './referralStats';
import type { Patient, ReferringSourceItem, Visit } from './types';

const src = (id: string, name: string, detailLabel: string | null = null) => ({ id, name, detailLabel }) as ReferringSourceItem;
const SOURCES = [src('doc', 'Doctor referral', 'Referring doctor'), src('wom', 'Word of mouth', 'Referred by'), src('web', 'Online', 'Online channel'), src('oth', 'Other', 'Details')];
const pat = (id: string, over: Partial<Patient> = {}) => ({ id, name: id.toUpperCase(), deletedAt: null, ...over }) as Patient;
const doc = (id: string, name: string) => pat(id, { referringSourceId: 'doc', referringSourceDetail: name });
const visit = (patientId: string, visitDate: string, over: Partial<Visit> = {}) =>
  ({ id: `${patientId}-${visitDate}`, patientId, visitDate, actualBillPaise: 100000, ...over }) as Visit;

const DEC = { from: '2026-12-01', to: '2026-12-31' };
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const run = (patients: Patient[], visits: Visit[], previous: typeof NOV | null = NOV) =>
  referralStats({ patients, visits, sources: SOURCES, range: DEC, previous, months: [NOV, DEC], today: '2026-12-28' });

describe('referral sources', () => {
  it('counts new patients only, by the month of their first visit', () => {
    const s = run(
      [doc('a', 'Dr Rao'), doc('b', 'Dr Rao'), pat('c')],
      [visit('a', '2026-11-10'), visit('a', '2026-12-02'), visit('b', '2026-12-05'), visit('b', '2026-12-09'), visit('c', '2026-12-20')]
    );
    expect(s.total).toBe(2);
    expect(s.previousTotal).toBe(1);
    expect(s.sources).toEqual([
      expect.objectContaining({ label: 'Doctor referral', newPatients: 1, before: 1, eligible: 1, cameBack: 1, billedPaise: 200000 }),
    ]);
    expect(s.notRecorded.map((p) => p.id)).toEqual(['c']);
    expect(s.monthly).toEqual([
      { label: 'Doctor referral', counts: [1, 1] },
      { label: 'Not recorded', counts: [0, 1] },
    ]);
    expect(s.monthlyTotals).toEqual([1, 2]);
  });

  it('gives nothing to compare with when there is no earlier period', () => {
    const s = run([doc('a', 'Dr Rao')], [visit('a', '2026-12-02')], null);
    expect(s.previousTotal).toBeNull();
    expect(s.sources[0].before).toBeNull();
  });

  it('merges spellings of one name, names a linked patient, and leaves out online channels', () => {
    const s = run(
      [
        doc('a', 'Dr. Mehta'), doc('b', 'dr mehta'), doc('c', 'dr mehta'),
        pat('r', { name: 'Sample Person' }),
        pat('x', { referringSourceId: 'wom', referredByPatientId: 'r' }),
        pat('g', { referringSourceId: 'web', referringSourceDetail: 'Google' }),
        pat('o', { referringSourceId: 'oth', referringSourceDetail: 'saw the board' }),
      ],
      ['a', 'b', 'c', 'x', 'g', 'o'].map((id, i) => visit(id, `2026-12-0${i + 1}`))
    );
    expect(s.people.map((p) => [p.name, p.kind, p.newPatients, p.lastReferral])).toEqual([
      ['dr mehta', 'Doctor referral', 3, '2026-12-03'],
      ['Sample Person', 'Your patient', 1, '2026-12-04'],
    ]);
  });

  it('keeps a regular referrer who has gone quiet in the list, and marks them', () => {
    const s = run([doc('a', 'Dr Old'), doc('b', 'Dr Old'), doc('c', 'Dr Once')],
      [visit('a', '2026-05-01'), visit('b', '2026-06-01'), visit('c', '2026-05-01')]);
    expect(s.people).toEqual([
      expect.objectContaining({ name: 'Dr Old', newPatients: 0, quiet: true }),
      expect.objectContaining({ name: 'Dr Once', newPatients: 0, quiet: false }),
    ]);
  });
});

describe('came back', () => {
  it('needs a second visit or a package, and waits 14 days before saying no', () => {
    expect(cameBackState([{}, {}] as Visit[], '2026-12-27', '2026-12-28')).toBe('back');
    expect(cameBackState([{ packageTotal: 5 }] as Visit[], '2026-12-27', '2026-12-28')).toBe('back');
    expect(cameBackState([{}] as Visit[], '2026-12-14', '2026-12-28')).toBe('not_back');
    expect(cameBackState([{}] as Visit[], '2026-12-15', '2026-12-28')).toBe('too_soon');
  });
});
