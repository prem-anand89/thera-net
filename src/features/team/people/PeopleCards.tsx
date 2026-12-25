import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { PeopleRow, StatusTone } from './peopleRows';
import { PEOPLE_SECTIONS, PEOPLE_SECTION_LABELS, isUnlinkedRow, personTarget } from './peopleRows';
import { RolePill, therapistInitials } from '@/features/settings/teamBits';
import { therapistColor } from '@/components/schedule/scheduleColors';
import type { ClinicRole } from '@/app/useClinicRole';
import { pillSmAccent, pillSmNeutral } from '@/components/ui';

const DOT: Record<StatusTone, string> = {
  ok: 'bg-[var(--moss-strong)]',
  wait: 'bg-[var(--amber-strong)]',
  off: 'bg-[var(--muted)]',
};
const TONE_TEXT: Record<StatusTone, string> = {
  ok: 'text-[var(--moss-strong)]',
  wait: 'text-[var(--amber-strong)]',
  off: 'text-[var(--muted)]',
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

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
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
const USERS = <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />;
const PHONE = <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />;


export interface PeopleCardsProps {
  rows: PeopleRow[];
  filter: string;
  hoursFor: (row: PeopleRow) => string;
  photoFor: (row: PeopleRow) => string | null;
  /** Opens the hours sheet (therapists). Omit when the viewer cannot change hours. */
  onEditHours?: (row: PeopleRow) => void;
  /** Opens "Record leave" for this person (HR on, admins and managers). */
  onRecordLeave?: (row: PeopleRow) => void;
  onResend?: (row: PeopleRow) => void;
  resendingUserId?: string | null;
  /** Names of the front desk people who use the shared desk login, for its card. */
  usedBy?: string[];
}

function PersonCard({ row, filter, hoursFor, photoFor, onEditHours, onRecordLeave, onResend, resendingUserId, usedBy }: PeopleCardsProps & { row: PeopleRow }) {
  const member = row.person?.member ?? null;
  const therapist = row.kind === 'therapist' ? row.person?.therapist ?? null : null;
  const hours = hoursFor(row);
  const inactive = row.tone === 'off' && row.status === 'Inactive';
  const shared = row.section === 'shared';
  const treatsPill = Boolean(therapist) && therapist!.active !== false && (member?.role === 'admin' || member?.role === 'manager');
  const target = personTarget(row);
  const canResend = Boolean(onResend) && Boolean(member) && member!.status !== 'active';
  const canInvite = !canResend && isUnlinkedRow(row);
  const canLeave = Boolean(onRecordLeave) && !inactive && !shared && (Boolean(therapist) || Boolean(row.staff));
  const canHours = Boolean(onEditHours) && Boolean(therapist) && therapist!.active !== false;
  const canShifts = row.kind === 'staff' && Boolean(row.staff) && !inactive;
  const hasFooter = canHours || canShifts || canLeave || canResend || canInvite;

  return (
    <li className="h-full">
      <article className={`flex h-full flex-col rounded-2xl border transition-colors hover:border-[var(--teal)] ${inactive ? 'border-dashed border-[var(--border)] bg-[var(--paper)] opacity-80' : 'border-[var(--border)] bg-[var(--surface)] shadow-sm'}`}>
        <Link {...target} search={{ filter }} aria-label={`Open ${row.name}`} className="relative flex flex-1 flex-col gap-3 p-4">
          <span aria-hidden className="absolute right-4 top-3 text-lg leading-none text-[var(--muted)]">›</span>
          <span className="flex items-start gap-3 pr-5">
            <Avatar name={row.name} photoUrl={photoFor(row)} ring={therapist ? therapistColor(therapist.id, therapist.color) : null} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 truncate font-display text-base font-semibold text-[var(--ink)]">{row.name}</span>
                {shared ? (
                  <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">Shared desk login</span>
                ) : member ? (
                  <span className="inline-flex"><RolePill role={member.role as Exclude<ClinicRole, 'unknown'>} /></span>
                ) : (
                  <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">{row.roleLabel}</span>
                )}
                {treatsPill && <span className="inline-block rounded-full bg-[var(--sky-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--sky)]">Treats patients</span>}
                {therapist?.publicBookable === false && (
                  <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">Not on online booking</span>
                )}
              </span>
              {(row.tone !== 'ok' || shared) && (
                <span className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${TONE_TEXT[row.tone]}`}>
                  <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[row.tone]}`} />
                  {row.tone === 'ok' ? row.lastSeen ?? 'Active' : row.statusDetail}
                </span>
              )}
            </span>
          </span>
          <span className="block space-y-2 pl-[60px] text-xs text-[var(--ink)]">
            {row.email && <Line icon={MAIL}>{row.email}</Line>}
            {!row.email && row.staff?.phone && <Line icon={PHONE}>{row.staff.phone}</Line>}
            {shared && usedBy && usedBy.length > 0 && <Line icon={USERS}>Used by {usedBy.join(', ')}</Line>}
            {therapist && <Line icon={BADGE}>{therapist.registrationNo ? `Reg. ${therapist.registrationNo}` : 'No registration no.'}</Line>}
            {!shared && hours && hours !== '—' && <Line icon={CLOCK}>{hours}</Line>}
          </span>
        </Link>
        {hasFooter && (
          <div className="flex min-h-11 flex-wrap items-center gap-2 border-t border-[var(--border)] px-4 py-2">
            {canHours && (
              <button type="button" className={pillSmAccent} onClick={() => onEditHours!(row)}>
                Edit hours
              </button>
            )}
            {canShifts && (
              <Link {...target} search={{ filter }} className={pillSmAccent}>
                Edit shifts
              </Link>
            )}
            {canLeave && (
              <button type="button" className={pillSmNeutral} onClick={() => onRecordLeave!(row)}>
                Record leave
              </button>
            )}
            {canResend && (
              <button type="button" className={pillSmNeutral} disabled={resendingUserId === member!.userId} onClick={() => onResend!(row)}>
                {resendingUserId === member!.userId ? 'Sending…' : 'Resend invite'}
              </button>
            )}
            {canInvite && (
              <Link {...target} search={{ filter, invite: true }} className={pillSmNeutral}>
                Invite to log in
              </Link>
            )}
          </div>
        )}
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

/** The cards under their section headings (Therapists (3), Admins & managers (2), Front desk & support, Shared logins). */
export function PeopleSections(props: PeopleCardsProps) {
  return (
    <div className="space-y-5">
      {PEOPLE_SECTIONS.map((section) => {
        const rows = props.rows.filter((r) => r.section === section);
        if (rows.length === 0) return null;
        const label = PEOPLE_SECTION_LABELS[section];
        return (
          <section key={section} aria-label={label} className="space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
              {label} <span className="font-medium">({rows.length})</span>
            </h2>
            <PeopleCards {...props} rows={rows} />
          </section>
        );
      })}
    </div>
  );
}
