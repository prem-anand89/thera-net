import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { PeopleRow } from './peopleRows';
import { personTarget } from './peopleRows';
import type { TodayLine } from './todayLine';
import { RolePill, therapistInitials } from '@/features/settings/teamBits';
import { therapistColor } from '@/components/schedule/scheduleColors';
import type { ClinicRole } from '@/app/useClinicRole';

const DOT: Record<TodayLine['tone'], string> = {
  ok: 'bg-[var(--moss-strong)]',
  wait: 'bg-[var(--amber-strong)]',
  off: 'bg-[var(--muted)]',
  away: 'bg-[var(--amber-strong)]',
};
const TONE_TEXT: Record<TodayLine['tone'], string> = {
  ok: 'text-[var(--moss-strong)]',
  wait: 'text-[var(--amber-strong)]',
  off: 'text-[var(--muted)]',
  away: 'text-[var(--amber-strong)]',
};

function Avatar({ name, photoUrl, ring }: { name: string; photoUrl: string | null; ring: string | null }) {
  const style = ring ? { boxShadow: `0 0 0 2px var(--surface), 0 0 0 4px ${ring}` } : undefined;
  return photoUrl ? (
    <img src={photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full border border-[var(--border)] object-cover" style={style} />
  ) : (
    <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-sm font-semibold text-[var(--teal-strong)]" style={style}>
      {therapistInitials(name)}
    </span>
  );
}

function Line({ icon, tone, children }: { icon: ReactNode; tone?: string; children: ReactNode }) {
  return (
    <span className={`flex items-center gap-2.5 ${tone ?? ''}`}>
      <svg aria-hidden className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {icon}
      </svg>
      <span className="truncate">{children}</span>
    </span>
  );
}

const MAIL = <path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />;
const CLOCK = <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />;
const BADGE = <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />;
const FLAG = <path d="M4 22V4M4 4h13l-2 4 2 4H4" />;
const PHONE = <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />;

const ACTION = 'inline-flex h-11 items-center text-xs font-medium text-[var(--teal)] hover:underline disabled:opacity-50';

export interface PeopleCardsProps {
  rows: PeopleRow[];
  filter: string;
  hoursFor: (row: PeopleRow) => string;
  photoFor: (row: PeopleRow) => string | null;
  todayFor: (row: PeopleRow) => TodayLine;
  /** "Away 18–19 Dec · Casual (CL)" for the next approved leave within 30 days, or null. */
  upcomingFor: (row: PeopleRow) => string | null;
  /** Leave requests waiting on this person (HR on, approvers). */
  waitingFor: (row: PeopleRow) => number;
  /** Opens the hours sheet (therapists). Omit when the viewer cannot change hours. */
  onEditHours?: (row: PeopleRow) => void;
  onResend?: (row: PeopleRow) => void;
  resendingUserId?: string | null;
}

function PersonCard({ row, filter, hoursFor, photoFor, todayFor, upcomingFor, waitingFor, onEditHours, onResend, resendingUserId }: PeopleCardsProps & { row: PeopleRow }) {
  const member = row.person?.member ?? null;
  const therapist = row.kind === 'therapist' ? row.person?.therapist ?? null : null;
  const today = todayFor(row);
  const hours = hoursFor(row);
  const upcoming = upcomingFor(row);
  const waiting = waitingFor(row);
  const inactive = row.tone === 'off' && row.status === 'Inactive';
  const treatsPill = Boolean(therapist) && therapist!.active !== false && (member?.role === 'admin' || member?.role === 'manager');
  const canResend = Boolean(onResend) && member && member.status !== 'active';
  const target = personTarget(row);

  return (
    <li className="h-full">
      <article className={`flex h-full flex-col rounded-2xl border transition-colors hover:border-[var(--teal)] ${inactive ? 'border-dashed border-[var(--border)] bg-[var(--paper)] opacity-80' : 'border-[var(--border)] bg-[var(--surface)] shadow-sm'}`}>
        <Link {...target} search={{ filter }} aria-label={`Open ${row.name}`} className="flex flex-1 flex-col gap-3 p-4 pb-3">
          <span className="flex items-start gap-3">
            <Avatar name={row.name} photoUrl={photoFor(row)} ring={therapist ? therapistColor(therapist.id, therapist.color) : null} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 truncate font-display text-base font-semibold text-[var(--ink)]">{row.name}</span>
                {member ? (
                  <RolePill role={member.role as Exclude<ClinicRole, 'unknown'>} />
                ) : (
                  <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">{row.roleLabel}</span>
                )}
                {treatsPill && <span className="inline-block rounded-full bg-[var(--sky-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--sky)]">Treats patients</span>}
                {therapist?.publicBookable === false && (
                  <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">Not on online booking</span>
                )}
              </span>
              <span className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${TONE_TEXT[today.tone]}`}>
                <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[today.tone]}`} />
                {today.text}
              </span>
            </span>
          </span>
          <span className="block space-y-2 pl-[60px] text-xs text-[var(--ink)]">
            {row.email && <Line icon={MAIL}>{row.email}</Line>}
            {!row.email && row.staff?.phone && <Line icon={PHONE}>{row.staff.phone}</Line>}
            {therapist && <Line icon={BADGE}>{therapist.registrationNo ? `Reg. ${therapist.registrationNo}` : 'No registration no.'}</Line>}
            {hours && hours !== '—' && <Line icon={CLOCK}>{hours}</Line>}
            {upcoming && (
              <Line icon={FLAG} tone="text-[var(--amber-strong)]">
                {upcoming}
              </Line>
            )}
            {waiting > 0 && (
              <span className="inline-block rounded-full bg-[var(--amber-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--amber-strong)]">
                {waiting} leave request{waiting === 1 ? '' : 's'} waiting ›
              </span>
            )}
          </span>
        </Link>
        <div className="flex items-center gap-4 border-t border-[var(--border)] px-4">
          {therapist && therapist.active !== false && onEditHours && (
            <button type="button" className={ACTION} onClick={() => onEditHours(row)}>
              Edit hours
            </button>
          )}
          {canResend && member && (
            <button type="button" className={ACTION} disabled={resendingUserId === member.userId} onClick={() => onResend!(row)}>
              {resendingUserId === member.userId ? 'Sending…' : 'Resend invite'}
            </button>
          )}
          <Link {...target} search={{ filter }} className={`${ACTION} no-underline`}>
            Open profile ›
          </Link>
        </div>
      </article>
    </li>
  );
}

/** A grid of cards, 1 column on phones, 2 on tablets, 3 on desktops. */
export function PeopleCards(props: PeopleCardsProps) {
  return (
    <ul className="grid gap-3 tab:grid-cols-2 desktop:grid-cols-3">
      {props.rows.map((row) => (
        <PersonCard key={row.key} {...props} row={row} />
      ))}
    </ul>
  );
}

const GROUPS: { order: number; label: string }[] = [
  { order: 0, label: 'Admins' },
  { order: 1, label: 'Managers' },
  { order: 2, label: 'Therapists' },
  { order: 3, label: 'Front desk' },
];

/** The team's cards under role headings (ADMINS (2), THERAPISTS (1) …). Support staff are shown apart, by `SupportStaffCards`. */
export function PeopleGroups(props: PeopleCardsProps) {
  const team = props.rows.filter((r) => r.order < 4);
  return (
    <div className="space-y-5">
      {GROUPS.map((g) => {
        const rows = team.filter((r) => r.order === g.order);
        if (rows.length === 0) return null;
        return (
          <section key={g.order} aria-label={g.label} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              {g.label} <span className="font-medium">({rows.length})</span>
            </h2>
            <PeopleCards {...props} rows={rows} />
          </section>
        );
      })}
    </div>
  );
}

/** Support-staff rows (receptionists, housekeeping, attendants), in their own cards. */
export function SupportStaffCards(props: PeopleCardsProps) {
  const rows = props.rows.filter((r) => r.order === 4);
  if (rows.length === 0) return null;
  return <PeopleCards {...props} rows={rows} />;
}
