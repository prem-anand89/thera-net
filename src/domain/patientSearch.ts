import type { Patient } from './types';

type Findable = Pick<Patient, 'name' | 'mrno' | 'phone' | 'deletedAt'>;

/**
 * Patients matching what was typed: any part of the name, the start of the patient ID, or three or more digits of the
 * phone number. Hidden patients are left out. Names that begin with the text come first, then the rest by name.
 */
export function findPatients<P extends Findable>(patients: readonly P[], query: string): P[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  // Letters mean a name or an ID ("AJ-104" is not a phone number).
  const digits = /[a-z]/.test(q) ? '' : q.replace(/\D/g, '');
  const rank = (p: P) => (p.name.toLowerCase().startsWith(q) ? 0 : 1);
  return patients
    .filter(
      (p) =>
        !p.deletedAt &&
        (p.name.toLowerCase().includes(q) || p.mrno.toLowerCase().startsWith(q) || (digits.length >= 3 && (p.phone ?? '').replace(/\D/g, '').includes(digits)))
    )
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
