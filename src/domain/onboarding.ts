import type { Therapist } from '@/domain/types';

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
