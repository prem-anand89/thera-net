import { describe, expect, it } from 'vitest';
import { findPatients } from './patientSearch';

const p = (name: string, mrno: string, phone: string | null = null, deletedAt: string | null = null) => ({ name, mrno, phone, deletedAt });
const all = [p('Ravi Kumar', 'AJ-104', '+91 98480 12345'), p('Kumari Devi', 'AJ-2'), p('Asha', 'KU-1', '9000012345'), p('Kumar Old', 'AJ-9', null, '2026-01-01')];
const names = (q: string) => findPatients(all, q).map((x) => x.name);

describe('findPatients', () => {
  it('finds by any part of the name, those that begin with it first', () => {
    expect(names('kumar')).toEqual(['Kumari Devi', 'Ravi Kumar']);
  });
  it('finds by the start of the patient ID and by three or more digits of the phone', () => {
    expect(names('aj-1')).toEqual(['Ravi Kumar']);
    expect(names('12345')).toEqual(['Asha', 'Ravi Kumar']);
    expect(names('98480 12')).toEqual(['Ravi Kumar']);
    expect(names('12')).toEqual([]);
  });
  it('leaves out hidden patients, and shows nobody before something is typed', () => {
    expect(names('old')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });
});
