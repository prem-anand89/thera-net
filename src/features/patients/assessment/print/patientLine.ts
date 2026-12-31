/** Age, sex and referrer as the clinical prints word them. */
import { patientAge } from '@/domain/athleteProfile';
import { REFERRING_SOURCE_LABELS, type Patient } from '@/domain/types';

function formatSexShort(sex: Patient['sex']): string | null {
  if (!sex) return null;
  const s = sex.trim().toLowerCase();
  if (s === 'male' || s === 'm') return 'M';
  if (s === 'female' || s === 'f') return 'F';
  return sex.trim().charAt(0).toUpperCase() + sex.trim().slice(1);
}

export function formatAgeSex(patient: Patient): string {
  const parts = [
    patientAge(patient) != null ? String(patientAge(patient)) : null,
    formatSexShort(patient.sex),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function resolveReferredBy(patient: Patient, referredBy?: string | null): string {
  if (referredBy && referredBy.trim()) return referredBy.trim();
  const base = patient.referringSource ? REFERRING_SOURCE_LABELS[patient.referringSource] : null;
  const detail = patient.referringSourceDetail?.trim() || null;
  const parts = [base, detail].filter(Boolean);
  // Nothing recorded prints a dash, never "Self" — that would state a referral nobody entered.
  return parts.length > 0 ? parts.join(' — ') : '—';
}
