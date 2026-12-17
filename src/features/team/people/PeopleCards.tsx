import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { PeopleRow, StatusTone } from './peopleRows';
import { personTarget } from './peopleRows';
import { RolePill, therapistInitials } from '@/features/settings/teamBits';
import type { ClinicRole } from '@/app/useClinicRole';

const DOT: Record<StatusTone, string> = {
  ok: 'bg-[var(--moss-strong)]',
  wait: 'bg-[var(--amber-strong)]',
  off: 'bg-[var(--muted)]',
};

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  return photoUrl ? (
    <img src={photoUrl} alt="" className="h-10 w-10 shrink-0 rounded-full border border-[var(--border)] object-cover" />
  ) : (
    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-sm font-semibold text-[var(--teal-strong)]">
      {therapistInitials(name)}
    </span>
  );
}

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg aria-hidden className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        {icon}
      </svg>
      <span className="truncate">{children}</span>
    </div>
  );
}

const MAIL = <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />;
const CLOCK = <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />;
const BADGE = <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />;

/**
 * Everyone on the team, one card each, in a grid (1 column on phones, 2 on tablets, 3 on desktops). The whole card opens
 * the person's page; `filter` rides along so Back returns to the same list.
 */
export function PeopleCards({
  rows,
  filter,
  hoursFor,
  photoFor,
}: {
  rows: PeopleRow[];
  filter: string;
  hoursFor: (row: PeopleRow) => string;
  photoFor: (row: PeopleRow) => string | null;
}) {
  return (
    <ul className="grid gap-3 tab:grid-cols-2 desktop:grid-cols-3">
      {rows.map((row) => {
        const member = row.person?.member ?? null;
        const therapist = row.kind === 'therapist' ? row.person?.therapist ?? null : null;
        const hours = hoursFor(row);
        const inactive = row.tone === 'off';
        return (
          <li key={row.key} className="h-full">
            <Link
              {...personTarget(row)}
              search={{ filter }}
              className={`flex h-full flex-col gap-3 rounded-2xl border p-4 transition-all hover:border-[var(--teal)] ${inactive ? 'border-dashed border-[var(--border)] bg-[var(--paper)] opacity-80' : 'border-[var(--border)] bg-[var(--surface)] shadow-sm'}`}
            >
              <span className="flex items-start gap-3">
                <Avatar name={row.name} photoUrl={photoFor(row)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-base font-semibold text-[var(--ink)]">{row.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    {member ? (
                      <RolePill role={member.role as Exclude<ClinicRole, 'unknown'>} />
                    ) : (
                      <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">{row.roleLabel}</span>
                    )}
                    {row.kind !== 'therapist' && row.person && (
                      <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">Doesn&apos;t treat patients</span>
                    )}
                    {therapist?.publicBookable === false && (
                      <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">Not on online booking</span>
                    )}
                  </span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[row.tone]}`} />
                    <span>
                      {row.status}
                      {row.lastSeen ? ` · ${row.lastSeen}` : ''}
                    </span>
                  </span>
                </span>
              </span>
              <span className="mt-1 block space-y-2 text-xs text-[var(--ink)]">
                {row.email && <Line icon={MAIL}>{row.email}</Line>}
                {therapist && <Line icon={BADGE}>{therapist.registrationNo ? `Reg. ${therapist.registrationNo}` : 'No registration no.'}</Line>}
                {hours && hours !== '—' && <Line icon={CLOCK}>{hours}</Line>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
