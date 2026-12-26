import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService } from '@/services';
import { SectionCard, StatTile, InfoTip, segOption, segTrack } from '@/components/ui';
import { formatWait, type EnquiryPeriodDays } from '@/domain/enquiryStats';
import type { UUID } from '@/domain/types';

const PERIODS: { days: EnquiryPeriodDays; label: string }[] = [
  { days: 90, label: 'Last 90 days' },
  { days: 30, label: 'Last 30 days' },
];

/** Numbers → Enquiries: how requests received in the period turned out. Admin and front desk only (the caller gates). */
export function EnquiriesStatsCard({ clinicId, today }: { clinicId: UUID; today?: string }) {
  const [days, setDays] = useState<EnquiryPeriodDays>(90);
  const stats = useLiveQuery(() => dashboardService.enquiryStats(clinicId, days, Date.now(), today), [clinicId, days, today]);

  return (
    <SectionCard
      title="Enquiries"
      badge={
        <InfoTip
          align="left"
          text="Requests received in the period, from the online booking page and added by staff. Booked means an enquiry that became an appointment; Attended means that appointment was marked arrived. Usual time is the middle value (median): half were quicker, half slower. Source is the clinic's Referral source."
        />
      }
      action={
        <div className={segTrack} role="group" aria-label="Enquiries period">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              className={segOption(days === p.days)}
              aria-pressed={days === p.days}
              onClick={() => setDays(p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
      }
    >
      {!stats ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <StatTile label="Received" value={stats.received} />
            <StatTile label="Booked" value={stats.booked} />
            <StatTile label="Attended" value={stats.attended} />
            <StatTile label="Closed" value={stats.closed} />
            <StatTile label="Open" value={stats.open} detail={`${stats.openOver24h} over 24 h`} />
            <StatTile label="Usual time to first contact" value={formatWait(stats.medianFirstContactMs)} />
            <StatTile label="Calls overdue" value={stats.followUpsOverdue} />
          </div>

          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">By type</h3>
            <dl className="space-y-1 text-sm">
              <Row label="Appointment requests" value={`${stats.byKind.appointment.received} received, ${stats.byKind.appointment.booked} booked (${pct(stats.byKind.appointment.booked, stats.byKind.appointment.received)}), ${stats.byKind.appointment.attended} attended`} />
              <Row label="General enquiries" value={`${stats.byKind.general.received} received, ${stats.byKind.general.closed} closed, ${stats.byKind.general.open} open`} />
            </dl>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Open, by time waiting</h3>
              <dl className="space-y-1 text-sm">
                <Row label="Today" value={stats.openByAge.today} />
                <Row label="1-2 days" value={stats.openByAge.oneToTwoDays} />
                <Row label="3-7 days" value={stats.openByAge.threeToSevenDays} />
                <Row label="Over 7 days" value={stats.openByAge.overSevenDays} />
              </dl>
            </div>
            <div className="space-y-3">
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Usual time to book
                </h3>
                <p className="font-num text-sm font-semibold">{formatWait(stats.medianToBookedMs)}</p>
              </div>
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Booked, by source</h3>
                {stats.bookedByReferralSource.length === 0 ? (
                  <p className="text-sm text-[var(--muted)]">None booked</p>
                ) : (
                  <dl className="space-y-1 text-sm">
                    {stats.bookedByReferralSource.map((row) => (
                      <Row key={row.label} label={row.label} value={row.count} />
                    ))}
                  </dl>
                )}
              </div>
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Booked, online or staff</h3>
                <dl className="space-y-1 text-sm">
                  <Row label="Online" value={stats.bookedBySource.online} />
                  <Row label="Staff" value={stats.bookedBySource.staff} />
                  {stats.bookedBySource.notRecorded > 0 && (
                    <Row label="Not recorded" value={stats.bookedBySource.notRecorded} />
                  )}
                </dl>
              </div>
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Closed, by reason</h3>
                {stats.closedByReason.length === 0 ? (
                  <p className="text-sm text-[var(--muted)]">None closed</p>
                ) : (
                  <dl className="space-y-1 text-sm">
                    {stats.closedByReason.map((row) => (
                      <Row key={row.label} label={row.label} value={row.count} />
                    ))}
                  </dl>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function pct(part: number, whole: number): string {
  return whole === 0 ? '0%' : `${Math.round((part / whole) * 100)}%`;
}

function Row({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5">
      <dt>{label}</dt>
      <dd className="font-num font-semibold">{value}</dd>
    </div>
  );
}
