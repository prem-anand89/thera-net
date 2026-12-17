import { Link } from '@tanstack/react-router';
import type { PeopleRow, StatusTone } from './peopleRows';
import { personTarget } from './peopleRows';
import { therapistInitials } from '@/features/settings/teamBits';

const DOT: Record<StatusTone, string> = {
  ok: 'bg-[var(--moss-strong)]',
  wait: 'bg-[var(--amber-strong)]',
  off: 'bg-[var(--muted)]',
};

function Status({ row }: { row: PeopleRow }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ink)]">
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[row.tone]}`} />
      {row.status}
    </span>
  );
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  return photoUrl ? (
    <img src={photoUrl} alt="" className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] object-cover" />
  ) : (
    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-xs font-semibold text-[var(--teal-strong)]">
      {therapistInitials(name)}
    </span>
  );
}

/**
 * Everyone on the team, one row each. A table from `tab:` up, cards on phones; the whole row opens the person's page
 * (one link per row, so nothing nests inside it). `filter` rides along so Back returns to the same list.
 */
export function PeopleTable({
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
    <>
      <div className="hidden overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] tab:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--paper)] text-xs text-[var(--muted)]">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Name</th>
              <th scope="col" className="px-3 py-2 font-medium">Role</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Hours</th>
              <th scope="col" className="px-3 py-2 font-medium">Last seen</th>
              <th scope="col" className="w-8 px-3 py-2"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {rows.map((row) => (
              <tr key={row.key} className="relative hover:bg-[var(--paper)]">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={row.name} photoUrl={photoFor(row)} />
                    <div className="min-w-0">
                      <Link
                        {...personTarget(row)}
                        search={{ filter }}
                        className="block truncate font-display font-semibold text-[var(--ink)] after:absolute after:inset-0 after:content-['']"
                      >
                        {row.name}
                      </Link>
                      <p className="truncate text-xs text-[var(--muted)]">
                        {row.email ?? ' '}
                        {row.kind === 'therapist' && row.person?.therapist?.publicBookable === false ? ' · Not on online booking' : ''}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs text-[var(--ink)]">
                  {row.roleLabel}
                  {row.kind !== 'therapist' && row.person && (
                    <span className="block text-caption text-[var(--muted)]">Doesn&apos;t treat patients</span>
                  )}
                </td>
                <td className="px-3 py-2.5"><Status row={row} /></td>
                <td className="px-3 py-2.5 text-xs text-[var(--muted)]">{hoursFor(row)}</td>
                <td className="px-3 py-2.5 text-xs text-[var(--muted)]">{row.lastSeen?.replace('Last seen ', '') ?? '—'}</td>
                <td aria-hidden className="px-3 py-2.5 text-[var(--muted)]">›</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 tab:hidden">
        {rows.map((row) => (
          <li key={row.key}>
            <Link
              {...personTarget(row)}
              search={{ filter }}
              className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 hover:bg-[var(--paper)]"
            >
              <Avatar name={row.name} photoUrl={photoFor(row)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-sm font-semibold text-[var(--ink)]">{row.name}</span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  {row.roleLabel}
                  {row.kind !== 'therapist' && row.person ? ' · Doesn’t treat patients' : ''}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <Status row={row} />
                {row.lastSeen && <span className="text-caption text-[var(--muted)]">{row.lastSeen}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
