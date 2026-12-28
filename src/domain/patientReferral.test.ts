import { describe, expect, it } from 'vitest';
import type { Patient } from './types';
import {
  isPatientReferralSource,
  normalizeReferrerName,
  patientsReferredBy,
  closeNames,
  referralNamesUsed,
  referrerLabel,
  referrerState,
  searchReferrers,
} from './patientReferral';

const mk = (over: Partial<Patient> & { id: string; name: string }): Patient =>
  ({ clinicId: 'c1', mrno: over.id.toUpperCase(), mrnoSource: 'hospital', age: null, sex: null, phone: null, primaryCondition: null, deletedAt: null, updatedAt: '2026-12-01T00:00:00Z', ...over }) as Patient;

const anita = mk({ id: 'a1', name: 'Anita Rao', phone: '+91 98450 11122', altPhone: '+91 91234 56789' });
const ravi = mk({ id: 'r1', name: 'Ravi Kumar', phone: '+91 99000 22233' });
const old = mk({ id: 'o1', name: 'Old Rao', deletedAt: '2026-11-01T00:00:00Z' });
const all = [anita, ravi, old];

describe('isPatientReferralSource', () => {
  it('uses the flag, and falls back to the default name only when the flag is missing', () => {
    expect(isPatientReferralSource({ name: 'Friends', isPatientReferral: true })).toBe(true);
    expect(isPatientReferralSource({ name: 'Word of mouth', isPatientReferral: false })).toBe(false);
    expect(isPatientReferralSource({ name: 'Word of Mouth ' })).toBe(true);
    expect(isPatientReferralSource({ name: 'Online' })).toBe(false);
    expect(isPatientReferralSource(null)).toBe(false);
  });
});

describe('searchReferrers', () => {
  it('finds by name, Patient ID start and phone or alternate phone digits; skips archived patients and the patient being edited', () => {
    expect(searchReferrers(all, 'anit').map((p) => p.id)).toEqual(['a1']);
    expect(searchReferrers(all, 'r1').map((p) => p.id)).toEqual(['r1']);
    expect(searchReferrers(all, '98450').map((p) => p.id)).toEqual(['a1']);
    expect(searchReferrers(all, '91234').map((p) => p.id)).toEqual(['a1']); // altPhone (RF4)
    expect(searchReferrers(all, 'rao').map((p) => p.id)).toEqual(['a1']); // Old Rao is archived
    expect(searchReferrers(all, 'anita', { excludeId: 'a1' })).toEqual([]);
    expect(searchReferrers(all, '  ')).toEqual([]);
  });
});

describe('referrerState / referrerLabel', () => {
  const lookup = (id: string) => all.find((p) => p.id === id);
  it('reads found, archived, missing and none', () => {
    expect(referrerLabel(referrerState('a1', lookup))).toBe('Anita Rao');
    expect(referrerLabel(referrerState('o1', lookup))).toBe('Old Rao (archived)');
    expect(referrerLabel(referrerState('gone', lookup))).toBe('Referred by a patient (not found)');
    expect(referrerLabel(referrerState(null, lookup))).toBeNull();
    expect(referrerState(undefined, lookup).kind).toBe('none');
  });
});

describe('patientsReferredBy', () => {
  it('lists non-deleted patients linked to the referrer, by name', () => {
    const list = [
      mk({ id: 'p1', name: 'Zed', referredByPatientId: 'a1' }),
      mk({ id: 'p2', name: 'Bea', referredByPatientId: 'a1' }),
      mk({ id: 'p3', name: 'Gone', referredByPatientId: 'a1', deletedAt: '2026-11-01T00:00:00Z' }),
      mk({ id: 'p4', name: 'Other', referredByPatientId: 'r1' }),
    ];
    expect(patientsReferredBy(list, 'a1').map((p) => p.name)).toEqual(['Bea', 'Zed']);
  });
});

describe('normalizeReferrerName', () => {
  it('groups the spellings of one doctor', () => {
    const keys = ['Dr. Mehta', 'Dr Mehta', 'dr mehta', ' DR.  MEHTA '].map(normalizeReferrerName);
    expect(new Set(keys)).toEqual(new Set(['mehta']));
    expect(normalizeReferrerName('Dr.A.Mehta')).toBe(normalizeReferrerName('Dr A Mehta'));
    expect(normalizeReferrerName('Dr.A.Mehta')).toBe('a mehta');
  });
  it('does not strip "dr" from the middle or start of a longer word, and returns "" for nothing', () => {
    expect(normalizeReferrerName('Drake Hospital')).toBe('drake hospital');
    expect(normalizeReferrerName('Anil Dr Rao')).toBe('anil dr rao');
    expect(normalizeReferrerName(null)).toBe('');
    expect(normalizeReferrerName('Dr.')).toBe('');
  });
});

describe('referralNamesUsed', () => {
  it('suggests names saved for the same source only, merging spellings and skipping archived patients', () => {
    const d = (id: string, source: string, detail: string | null, extra: Partial<Patient> = {}) =>
      mk({ id, name: id, referringSourceId: source, referringSourceDetail: detail, ...extra });
    const list = [
      d('a', 'doc', 'Dr. Mehta'),
      d('b', 'doc', 'Dr Mehta'),
      d('c', 'doc', 'Dr Mehta'),
      d('d', 'doc', 'Dr. Rao'),
      d('e', 'hosp', 'City Hospital'),
      d('f', 'doc', 'Dr Gone', { deletedAt: '2026-01-01T00:00:00Z' }),
      d('g', 'doc', '  '),
      d('h', 'doc', null),
    ];
    expect(referralNamesUsed(list, 'doc')).toEqual([{ name: 'Dr Mehta', uses: 3 }, { name: 'Dr. Rao', uses: 1 }]);
    expect(referralNamesUsed(list, 'hosp').map((x) => x.name)).toEqual(['City Hospital']);
    expect(referralNamesUsed(list, 'none')).toEqual([]);
  });
});

describe('closeNames', () => {
  const names = ['Dr A. Mehta', 'Dr S. Rao', 'Sample Person'];
  it('finds a misspelt name', () => {
    expect(closeNames('Metha', names)).toEqual(['Dr A. Mehta']);
    expect(closeNames('dr smaple', names)).toEqual(['Sample Person']);
  });
  it('says nothing for short or unrelated text', () => {
    expect(closeNames('Ra', names)).toEqual([]);
    expect(closeNames('Kumar', names)).toEqual([]);
  });
});
