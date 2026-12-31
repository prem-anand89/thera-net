import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { btnPrimary, ErrorNote, Field, inputCls, linkChip, LoadingRows, Pill, RupeeInput, SectionCard } from '@/components/ui';
import { clinicTimezone } from '@/domain/clinicRegion';
import { cashDifference, dayClosePlaceLabel, type DayClose, type DayClosePlace } from '@/domain/dayClose';
import { formatAmount, type Paise } from '@/domain/money';
import { toFriendlyMessage } from '@/lib/errors';
import { dayCloseService } from '@/services/dayCloseService';

const TONE = { ok: 'text-[var(--moss)]', short: 'text-[var(--rust-text)]', over: 'text-[var(--amber-strong)]' } as const;

/**
 * Close the day: the cash the Daybook expects, the cash counted in the drawer, and the difference. Closes what the
 * Daybook is showing (one place, or all of them), for one day. Closing locks nothing: a payment changed later shows here
 * as a changed expected amount, and the day can be counted again.
 */
export function CloseDayCard({ day, place, showPlace, expectedPaise }: { day: string; place: DayClosePlace; showPlace: boolean; expectedPaise: Paise }) {
  const clinic = useClinic();
  const [saved, setSaved] = useState<DayClose | null | undefined>(undefined);
  const [counting, setCounting] = useState(false);
  const [counted, setCounted] = useState<Paise | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setSaved(undefined);
    setCounting(false);
    setCounted(null);
    setNote('');
    setError(null);
    dayCloseService
      .get(clinic.id, day, place)
      .then((d) => live && setSaved(d))
      .catch((e: unknown) => {
        if (!live) return;
        setSaved(null);
        setError(toFriendlyMessage(e));
      });
    return () => {
      live = false;
    };
  }, [clinic.id, day, place]);

  async function close() {
    if (counted === null) {
      setError('Enter the cash you counted.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setSaved(await dayCloseService.close(clinic.id, day, place, { expectedPaise, countedPaise: counted, note }));
      setCounting(false);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function countAgain() {
    setCounted(saved?.countedPaise ?? null);
    setNote(saved?.note ?? '');
    setCounting(true);
  }

  const showForm = saved === null || counting;
  const line = 'flex items-baseline justify-between gap-3 text-sm';
  const difference = (value: Paise, against: Paise) => {
    const d = cashDifference(against, value);
    return <span className={`font-num font-semibold ${TONE[d.tone]}`}>{d.text}</span>;
  };

  return (
    <SectionCard title={showPlace ? `Close the day · ${dayClosePlaceLabel(place)}` : 'Close the day'} badge={saved && !counting ? <Pill tone="green">Closed</Pill> : undefined}>
      {saved === undefined ? (
        <LoadingRows rows={2} label="Loading the count" />
      ) : showForm ? (
        <div className="space-y-3">
          <p className={line}>
            <span className="text-[var(--muted)]">Expected cash</span>
            <span className="font-num font-semibold text-[var(--ink)]">{formatAmount(expectedPaise)}</span>
          </p>
          <Field label="Counted cash" htmlFor="close-day-counted" hint="Leave out the change you keep in the drawer.">
            <RupeeInput id="close-day-counted" valuePaise={counted} onChange={setCounted} disabled={busy} />
          </Field>
          {counted !== null && (
            <p className={line} aria-live="polite">
              <span className="text-[var(--muted)]">Difference</span>
              {difference(counted, expectedPaise)}
            </p>
          )}
          <Field label="Note (optional)" htmlFor="close-day-note">
            <input id="close-day-note" className={inputCls} maxLength={300} placeholder="e.g. 200 paid for tea" value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorNote message={error} />
          <div className="flex items-center gap-3">
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void close()}>
              {busy ? 'Saving…' : 'Close the day'}
            </button>
            {counting && (
              <button type="button" className={linkChip} disabled={busy} onClick={() => setCounting(false)}>
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        saved && (
          <div className="space-y-2">
            <p className={line}>
              <span className="text-[var(--muted)]">Expected cash</span>
              <span className="font-num text-[var(--ink)]">{formatAmount(saved.expectedPaise)}</span>
            </p>
            <p className={line}>
              <span className="text-[var(--muted)]">Counted cash</span>
              <span className="font-num text-[var(--ink)]">{formatAmount(saved.countedPaise)}</span>
            </p>
            <p className={line}>
              <span className="text-[var(--muted)]">Difference</span>
              {difference(saved.countedPaise, saved.expectedPaise)}
            </p>
            {saved.note && <p className="text-sm text-[var(--ink)]">{saved.note}</p>}
            {saved.expectedPaise !== expectedPaise && (
              <p className="text-xs text-[var(--amber-strong)]">Cash for this day has changed since: it is now {formatAmount(expectedPaise)}.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--muted)]">
              <span>
                {saved.closedByName ? `${saved.closedByName}, ` : ''}
                {new Intl.DateTimeFormat('en-IN', { timeZone: clinicTimezone(clinic), day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(saved.closedAt))}
                {saved.timesCounted > 1 ? ` · counted ${saved.timesCounted} times` : ''}
              </span>
              <button type="button" className={linkChip} onClick={countAgain}>
                Count again
              </button>
            </div>
          </div>
        )
      )}
    </SectionCard>
  );
}
