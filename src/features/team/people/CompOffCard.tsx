import { useEffect, useState } from 'react';
import { ErrorNote, pillSmNeutral } from '@/components/ui';
import { CompOffHistorySheet } from '@/features/compOff/CompOffHistorySheet';
import { compOffDays, expiringLine } from '@/features/compOff/compOffText';
import { toFriendlyMessage } from '@/lib/errors';
import { compOffService, type CompOffSummary } from '@/services/compOffService';
import type { Clinic } from '@/domain/types';
import { Card } from './PersonCards';

/** A person's comp-off balance, with the whole history in a sheet. For HR managers and the person themselves. */
export function CompOffCard({ clinic, kind, id }: { clinic: Clinic; kind: 'therapist' | 'staff'; id: string }) {
  const [summary, setSummary] = useState<CompOffSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    setSummary(null);
    setError(null);
    compOffService
      .ledger(clinic.id, kind === 'therapist' ? { therapistId: id } : { staffId: id })
      .then((s) => live && setSummary(s))
      .catch((e) => live && setError(e instanceof Error && e.message ? e.message : toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [clinic.id, kind, id]);

  const expiring = summary ? expiringLine(summary) : null;
  return (
    <Card
      title="Comp-off"
      action={
        <button type="button" className={pillSmNeutral} disabled={!summary} onClick={() => setOpen(true)}>
          Show history
        </button>
      }
    >
      <ErrorNote message={error} />
      {summary ? (
        <>
          <p className="text-sm font-semibold text-[var(--ink)]">{compOffDays(summary.available)}</p>
          {expiring && <p className="text-xs text-[var(--muted)]">{expiring}</p>}
        </>
      ) : (
        !error && <p className="text-xs text-[var(--muted)]">Loading…</p>
      )}
      <CompOffHistorySheet open={open} onClose={() => setOpen(false)} summary={summary} />
    </Card>
  );
}
