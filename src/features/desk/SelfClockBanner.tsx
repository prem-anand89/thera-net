import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSelfAttendance } from '@/app/SelfAttendance';
import { clinicTimezone } from '@/domain/clinicRegion';
import { pillSmAccent, pillSmAttention, pillSmPrimary } from '@/components/ui';
import { endOfShiftState } from './endOfShift';
import { formatClinicTime } from './deskTime';
import { useClockActions } from './useClockActions';

const TICK_MS = 30_000;
const CLOCK_IN_LEAD_MS = 30 * 60_000;
const OFF_DAY_ASK_MS = 9 * 60 * 60_000;

/** The strip under the header for people with their own login: clock in near shift start, and the forgotten clock-out question. */
export function SelfClockBanner() {
  const { eligible, deskPinOnly, open: openSession } = useSelfAttendance();
  if (!eligible || (deskPinOnly && !openSession)) return null;
  // A PIN-only person is never asked to clock in here, but still gets the shift-ended and off-day questions while clocked in.
  return <SelfClockBannerInner allowClockIn={!deskPinOnly} />;
}

function SelfClockBannerInner({ allowClockIn }: { allowClockIn: boolean }) {
  const clinic = useClinic();
  const { open, lastToday, shiftToday, dayOff, busy, error, stillHere } = useSelfAttendance();
  const actions = useClockActions();
  const zone = clinicTimezone(clinic);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(t);
  }, []);

  const t = now.getTime();
  let tone: 'teal' | 'amber' | null = null;
  let message = '';
  let kind: 'in' | 'ended' | 'offday' | null = null;

  if (!open) {
    if (allowClockIn && !lastToday && !dayOff && shiftToday) {
      const start = new Date(shiftToday.start).getTime();
      const end = new Date(shiftToday.end).getTime();
      if (t >= start - CLOCK_IN_LEAD_MS && t < end) {
        const at = formatClinicTime(shiftToday.start, zone);
        kind = 'in';
        tone = 'teal';
        message = t < start ? `Your shift starts at ${at}` : `Your shift started at ${at}`;
      }
    }
  } else if (open.scheduledEndAt) {
    if (endOfShiftState(open, now, clinic.attendanceBufferMin ?? 30) === 'ask') {
      kind = 'ended';
      tone = 'amber';
      message = `Your shift ended at ${formatClinicTime(open.scheduledEndAt, zone)}. Still working?`;
    }
  } else if (open.offDay) {
    const snoozed = open.snoozedUntil ? t <= new Date(open.snoozedUntil).getTime() : false;
    if (t >= new Date(open.startedAt).getTime() + OFF_DAY_ASK_MS && !snoozed) {
      kind = 'offday';
      tone = 'amber';
      message = 'You have been clocked in for 9 hours. Still working?';
    }
  }

  if (!kind || !tone) return null;
  const pill = 'min-h-[44px] px-5 desktop:min-h-0';
  return (
    <>
    <div className={`border-b ${tone === 'amber' ? 'border-[var(--amber)] bg-[var(--amber-light)]' : 'border-[var(--teal)] bg-[var(--teal-light)]'}`}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm text-[var(--ink)]">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{message}</p>
          {error && <p className="text-xs text-[var(--rust)]">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kind === 'in' ? (
            <button type="button" className={`${pillSmPrimary} ${pill}`} disabled={busy} onClick={() => actions.clockIn()}>
              Clock in
            </button>
          ) : (
            <>
              <button type="button" className={`${pillSmPrimary} ${pill}`} disabled={busy} onClick={() => void stillHere()}>
                Still here
              </button>
              {kind === 'ended' && open?.scheduledEndAt ? (
                <>
                  {/* Two honest answers, like the desk bar: leave at the shift end, or only now (which keeps the extra time and can be undone). */}
                  <button type="button" className={`${pillSmAccent} ${pill}`} disabled={busy} onClick={() => actions.clockOut('scheduled_end')}>
                    {`Clock out at ${formatClinicTime(open.scheduledEndAt, zone)}`}
                  </button>
                  <button type="button" className={`${pillSmAttention} ${pill}`} disabled={busy} onClick={() => actions.clockOut('now')}>
                    Clock out now
                  </button>
                </>
              ) : (
                <button type="button" className={`${pillSmAccent} ${pill}`} disabled={busy} onClick={() => actions.clockOut('now')}>
                  Clock out
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
    {actions.confirm}
    </>
  );
}
