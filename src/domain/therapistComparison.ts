/**
 * Who sees Team performance (Trends section, its jump-nav pill, the printable trends review):
 * an admin, or an Operations Manager while HR is enabled, on a plan that includes the revenue split,
 * in a clinic with two or more active therapists. One therapist has nobody to compare against, and
 * therapists / front desk never see colleagues' revenue.
 */
export function showsTherapistComparison({
  isAdmin,
  isManager = false,
  canManageHr = false,
  hasRevenueSplit,
  activeTherapistCount,
}: {
  isAdmin: boolean;
  isManager?: boolean;
  canManageHr?: boolean;
  hasRevenueSplit: boolean;
  activeTherapistCount: number;
}): boolean {
  return (isAdmin || (isManager && canManageHr)) && hasRevenueSplit && activeTherapistCount >= 2;
}
