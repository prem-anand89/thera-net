import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { IconLedger } from '@/components/NavIcons';

/**
 * "My pay" in the account menu: for a login linked to a therapist on a plan with team pay (Clinic and up). Lite and
 * Solo never lock a pay month, so there is nothing to show there.
 */
export function MyPayMenuItem({ clinicId, isAdmin, className, iconClassName, onNavigate }: { clinicId: string; isAdmin: boolean; className: string; iconClassName: string; onNavigate: () => void }) {
  const entitlements = useEntitlements(clinicId);
  const clinic = useClinic();
  if (!entitlements.can('teamPay')) return null;
  // The clinic can switch My pay off for therapists; an admin keeps their own slips.
  if (clinic.therapistsSeeOwnPay === false && !isAdmin) return null;
  return (
    <Link to="/my-pay" role="menuitem" className={className} onClick={onNavigate}>
      <IconLedger className={iconClassName} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block leading-tight">My pay</span>
        <span className="mt-0.5 block text-xs text-[var(--muted)]">Payslips for locked months</span>
      </span>
    </Link>
  );
}
