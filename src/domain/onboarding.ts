import type { Therapist, Clinic } from '@/domain/types';

export function hasPasswordIdentity(
  identities: { provider: string }[] | undefined
): boolean {
  return identities?.some((i) => i.provider === 'email') ?? false;
}

/** Routes still reachable while a linked therapist has not yet confirmed their profile. */
export function isPathAllowedDuringProfileConfirm(pathname: string): boolean {
  if (pathname === '/reset-password') return true;
  if (pathname === '/setup') return true;
  if (pathname.startsWith('/f/')) return true;
  if (pathname.startsWith('/book/')) return true;
  // HEP: the patient's exercise page (no login) and the HEP area.
  if (pathname.startsWith('/p/')) return true;
  if (pathname === '/hep') return true;
  return false;
}

export function therapistNeedsProfileConfirm(
  therapist: Pick<Therapist, 'userId' | 'profileConfirmedAt'> | undefined,
  userId: string | undefined
): boolean {
  if (!therapist || !userId || therapist.userId !== userId) return false;
  return therapist.profileConfirmedAt == null || therapist.profileConfirmedAt === '';
}

export type ProfileGap = 'signature' | 'qualification' | 'registration';

/** Profile items a logged-in therapist can still add after the forced profile page. Signature/registration only matter with clinical documents on. */
export function therapistProfileGaps(
  t: Pick<Therapist, 'signaturePath' | 'qualification' | 'registrationNo'> | undefined,
  clinic: Pick<Clinic, 'clinicalDocsEnabled'>
): ProfileGap[] {
  if (!t || !clinic.clinicalDocsEnabled) return [];
  const out: ProfileGap[] = [];
  if (!t.signaturePath) out.push('signature');
  if (!t.qualification?.trim()) out.push('qualification');
  if (!t.registrationNo?.trim()) out.push('registration');
  return out;
}
