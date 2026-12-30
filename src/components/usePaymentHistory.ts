import { useCallback, useEffect, useState } from 'react';
import type { PaymentChange, UUID } from '@/domain/types';
import { paymentChangeService } from '@/services/paymentChangeService';

/** The record of changes, read from the server when a sheet opens and after each change. */
export function usePaymentHistory(of: { visitIds: UUID[] } | { patientId: UUID } | null) {
  const [entries, setEntries] = useState<PaymentChange[]>();
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const key = of ? JSON.stringify(of) : null;
  useEffect(() => {
    if (!key) return;
    let live = true;
    paymentChangeService
      .history(JSON.parse(key) as { visitIds: UUID[] } | { patientId: UUID })
      .then((rows) => {
        if (!live) return;
        setEntries(rows);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [key, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { entries, failed, reload };
}
