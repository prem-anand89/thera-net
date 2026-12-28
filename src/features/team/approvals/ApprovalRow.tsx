import type { ReactNode } from 'react';
import { PersonLink } from '@/features/team/people/PersonLink';
import { PersonAvatar } from '@/features/team/PersonAvatar';

export const ASK_AN_ADMIN = 'Ask an admin';

/** Who a row is about: their name links to their page, their initials carry their schedule colour. */
export interface ApprovalPerson {
  name: string;
  color?: string;
  photoPath?: string | null;
  therapistId?: string | null;
  staffId?: string | null;
}

/** One item in Approvals: who, when, one or two plain lines, then what you can do about it. */
export function ApprovalRow({
  person,
  when,
  children,
  warning,
  error,
  actions,
}: {
  person: ApprovalPerson;
  when?: ReactNode;
  children?: ReactNode;
  /** An amber line: something to know before deciding. */
  warning?: ReactNode;
  error?: string | null;
  actions?: ReactNode;
}) {
  return (
    <li className="flex gap-3 py-3">
      <PersonAvatar name={person.name} color={person.color} photoPath={person.photoPath} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 text-sm font-medium text-[var(--ink)]">
            <PersonLink therapistId={person.therapistId} staffId={person.staffId} className="hover:text-[var(--teal)]">
              {person.name}
            </PersonLink>
          </span>
          {when && <span className="shrink-0 whitespace-nowrap text-xs text-[var(--muted)]">{when}</span>}
        </div>
        <div className="break-words text-label text-[var(--muted)]">{children}</div>
        {warning && <div className="text-label text-[var(--amber-strong)]">{warning}</div>}
        {error && (
          <p role="alert" className="text-label text-[var(--rust)]">
            {error}
          </p>
        )}
        {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </li>
  );
}

/** A titled group of rows ("Leave requests"). */
export function ApprovalGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="font-display text-sm font-semibold text-[var(--ink)]">{title}</h3>
      {children}
    </section>
  );
}
