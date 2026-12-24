import { useEffect, useState } from 'react';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveLeft, type LeaveBalance } from '@/domain/leave';
import { leaveTypeWord } from '@/domain/leaveCalendar';
import type { Clinic } from '@/domain/types';
import { leaveService } from '@/services/leaveService';
import { plainDays } from './calendar/barText';
import { TRACKED_LEAVE } from './leaveChange';

type Who = { therapistId?: string | null; staffId?: string | null };

/** "9 casual, 5 sick left": the first two tracked types, all the account menu has room for. Null when nothing is tracked. */
export function myLeaveLine(balances: readonly LeaveBalance[], who: Who, india: boolean): string | null {
  const parts = TRACKED_LEAVE.flatMap((t) => {
    const b = findLeaveBalance(balances, who, t);
    return b ? [`${plainDays(leaveLeft(b))} ${leaveTypeWord(t, india).toLowerCase()}`] : [];
  }).slice(0, 2);
  return parts.length > 0 ? `${parts.join(', ')} left` : null;
}

/** The signed-in person's own days left, read when `on` turns true (the menu opens). Null while reading or when it can't be read. */
export function useMyLeaveLine(clinic: Clinic, on: boolean, { therapistId, staffId }: Who): string | null {
  const india = clinicCountryCode(clinic) === '+91';
  const [balances, setBalances] = useState<LeaveBalance[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    leaveService
      .balances(clinic.id)
      .then((rows) => live && setBalances(rows))
      .catch(() => live && setBalances(null));
    return () => {
      live = false;
    };
  }, [on, clinic.id]);
  // An admin or manager gets everyone's; only their own is shown.
  return balances ? myLeaveLine(balances, { therapistId, staffId }, india) : null;
}
