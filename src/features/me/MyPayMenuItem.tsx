import { Link } from '@tanstack/react-router';
import { useEntitlements } from '@/app/useEntitlements';
import { IconLedger } from '@/components/NavIcons';

/**
 * "My payslips" in the account menu: for a login linked to a therapist on a plan with team pay (Clinic and up). Lite and
 * Solo never lock a pay month, so there is nothing to show there.
 */
export function MyPayMenuItem({ clinicId, className, iconClassName, onNavigate }: { clinicId: string; className: string; iconClassName: string; onNavigate: () => void }) {
  const entitlements = useEntitlements(clinicId);
  if (!entitlements.can('teamPay')) return null;
  return (
    <Link to="/my-pay" role="menuitem" className={className} onClick={onNavigate}>
      <IconLedger className={iconClassName} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block leading-tight">My payslips</span>
        <span className="mt-0.5 block text-xs text-[var(--muted)]">Ask for a month's payslip</span>
      </span>
    </Link>
  );
}
