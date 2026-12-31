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
  if (pathname.startsWith('/b/')) return true;
  if (pathname.startsWith('/book/')) return true;
  // HEP: the patient's exercise page (no login) and the HEP area.
  if (pathname.startsWith('/p/')) return true;
  if (pathname.startsWith('/pay/')) return true;
  if (pathname === '/platform-admin') return true;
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

/**
 * A partner's own signature is printed on their bills only when the clinic has chosen "Each partner signs their own" (Settings › Who signs bills)
 * and the partner (an admin who treats patients) has uploaded one (`printedSignature`, documentIdentity.ts). Clinical
 * notes print a blank line to sign by hand when there is no image, so nothing else needs a signature.
 */
export function partnerSignatureMissing(
  t: Pick<Therapist, 'signaturePath' | 'active'> | undefined,
  clinic: Pick<Clinic, 'invoiceSignatory'>,
  isAdmin: boolean
): boolean {
  return Boolean(t && t.active !== false && isAdmin && clinic.invoiceSignatory === 'partners' && !t.signaturePath);
}
