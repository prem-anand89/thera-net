import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { dashboardService } from '@/services';
import { SectionCard, StatTile, InfoTip, pillSmAccent } from '@/components/ui';
import type { DateRange, LabelCount } from '@/domain/enquiryStats';
import { formatAmount } from '@/domain/money';
import type { UUID } from '@/domain/types';

/** Numbers › Trends → Enquiries: what became of the people who asked. Admin, manager and front desk (the caller gates). */
export function EnquiriesStatsCard({
  clinicId,
  today,
  timeZone,
  range,
  previous,
  periodLabel,
  showBilled,
  allDepartments,
}: {
  clinicId: UUID;
  today: string;
  timeZone: string;
  range: DateRange;
  /** The period to compare with (the month before), or null for none. */
  previous: DateRange | null;
  periodLabel: string;
  /** Front desk sees how quickly people were answered instead of money. */
  showBilled: boolean;
  allDepartments: boolean;
}) {
  const data = useLiveQuery(
    () => dashboardService.enquiryJourney(clinicId, range, previous, { now: Date.now(), today, timeZone }),
    [clinicId, range.from, range.to, previous?.from, today, timeZone]
  );
  const s = data?.now;
  const before = data?.before ?? null;
  const bookedPct = s && s.asked >= 10 ? Math.round((s.booked / s.asked) * 100) : null;
  const beforePct = before && before.asked >= 10 ? Math.round((before.booked / before.asked) * 100) : null;

  return (
    <SectionCard
      title="Enquiries"
      badge={
        <InfoTip
          align="left"
          text="Appointment requests received in this period, followed to today. Duplicates are left out. Came back again means a second visit; people who first came under 14 days ago are not counted yet."
        />
      }
      subtitle={`${periodLabel}${allDepartments ? ', all departments' : ''}`}
      action={
        <Link to="/enquiries" className={pillSmAccent}>
          Open Enquiries
        </Link>
      }
    >
      {!data || !s ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{data.open.open} open now</span>
            {data.open.callsOverdue > 0 && (
              <span className="rounded-full bg-[var(--rust-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--rust)]">
                {data.open.callsOverdue} {data.open.callsOverdue === 1 ? 'call' : 'calls'} overdue
              </span>
            )}
            {data.open.notContacted > 0 && (
              <span className="rounded-full bg-[var(--teal-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal-strong)]">
                {data.open.notContacted} not contacted yet
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 tab:grid-cols-4">
            <StatTile
              label="Booked an appointment"
              value={
                bookedPct != null ? (
                  <>
                    {bookedPct}%
                    <Change now={bookedPct} before={beforePct} suffix="%" />
                  </>
                ) : (
                  `${s.booked} of ${s.asked}`
                )
              }
              detail={bookedPct != null ? `${s.booked} of ${s.asked} requests` : 'requests'}
            />
            <StatTile
              label="Came for the appointment"
              value={`${s.came} of ${s.dueSoFar}`}
              detail={s.toCome > 0 ? `${s.toCome} more still to come` : 'None still to come'}
            />
            <StatTile
              label="Came back again"
              value={`${s.cameBack} of ${s.backEligible}`}
              detail={s.tooSoon > 0 ? `${s.tooSoon} came under 14 days ago` : 'Had a second visit'}
            />
            {showBilled ? (
              <StatTile
                label="Billed from enquiries"
                value={
                  <>
                    {formatAmount(s.billedPaise)}
                    {before && before.billedPaise > 0 && (
                      <Change
                        now={Math.round(((s.billedPaise - before.billedPaise) / before.billedPaise) * 100)}
                        before={0}
                        suffix="%"
                      />
                    )}
                  </>
                }
                detail={`From the ${s.came} who came`}
              />
            ) : (
              <StatTile label="Replied within a day" value={`${s.repliedWithinDay} of ${s.asked}`} detail="Contacted or booked" />
            )}
          </div>
          <p className="text-xs text-[var(--muted)]">
            {s.addedByStaff} {s.addedByStaff === 1 ? 'request was' : 'requests were'} added by staff, {s.cameOnline} came online.
          </p>

          <div className="grid grid-cols-1 gap-x-8 gap-y-4 border-t border-[var(--border)] pt-3 sm:grid-cols-2">
            <List
              title="Why they did not book"
              rows={s.whyNot}
              empty="Nobody was closed without booking"
              note={s.stillOpen > 0 ? `${s.stillOpen} more ${s.stillOpen === 1 ? 'request is' : 'requests are'} still open.` : null}
            />
            <List
              title="People who first asked a question"
              rows={
                s.questions.total === 0
                  ? []
                  : [
                      { label: 'Asked for an appointment', count: s.questions.becameRequest },
                      { label: 'Answered, nothing more needed', count: s.questions.answered },
                      { label: 'Did not go ahead', count: s.questions.droppedOut },
                      { label: 'Still open', count: s.questions.stillOpen },
                    ]
              }
              empty="No questions in this period"
              note={s.topics.length > 0 ? `Asked about: ${s.topics.map((t) => `${t.label.toLowerCase()} ${t.count}`).join(', ')}.` : null}
            />
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function Change({ now, before, suffix }: { now: number; before: number | null; suffix: string }): ReactNode {
  if (before == null || now === before) return null;
  const up = now > before;
  return (
    <span className="ml-1.5 text-xs font-semibold" style={{ color: up ? 'var(--moss)' : 'var(--rust)' }}>
      {up ? '▲' : '▼'} {Math.abs(now - before)}
      {suffix}
    </span>
  );
}

function List({ title, rows, empty, note }: { title: string; rows: LabelCount[]; empty: string; note: string | null }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-[var(--ink)]">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{empty}</p>
      ) : (
        <dl className="divide-y divide-[var(--border)] text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex justify-between gap-3 py-1.5">
              <dt>{r.label}</dt>
              <dd className="font-num font-semibold">{r.count}</dd>
            </div>
          ))}
        </dl>
      )}
      {note && <p className="mt-1.5 text-xs text-[var(--muted)]">{note}</p>}
    </div>
  );
}
