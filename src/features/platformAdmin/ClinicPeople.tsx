import { LoadingRows, SectionCard } from '@/components/ui';
import { CLINIC_ROLE_LABELS } from '@/app/useClinicRole';
import type { ClinicPerson } from '@/services/platformAdminService';
import { ago, Initials, upperFirst } from './ClinicList';
import { daysSince } from './clinicStage';

/** Not used for this long: worth asking the clinic whether the person still works there. */
const LONG_UNUSED_DAYS = 60;

function roleLine(p: ClinicPerson): string {
  if (p.role === null) return 'Therapist, no login';
  if (p.sharedDesk) return `${CLINIC_ROLE_LABELS[p.role]}, shared by the desk`;
  return p.treats && p.role !== 'therapist' ? `${CLINIC_ROLE_LABELS[p.role]}, also treats patients` : CLINIC_ROLE_LABELS[p.role];
}

/** When they last opened the app here, and whether that is worth a look. */
function lastUse(p: ClinicPerson, now: number): { text: string; look: boolean } | null {
  if (p.role === null) return null;
  if (p.neverSignedIn) return { text: 'Never signed in', look: true };
  if (p.lastActiveAt === null) return { text: 'Not opened yet', look: false };
  return { text: upperFirst(ago(p.lastActiveAt, now)), look: (daysSince(p.lastActiveAt, now) ?? 0) >= LONG_UNUSED_DAYS };
}

/** Everyone who works at the clinic, to notice a login that should not be there. Only the clinic's admin can change it. */
export function ClinicPeople({ people, now }: { people: ClinicPerson[] | null; now: number }) {
  return (
    <SectionCard title="People" subtitle="To add or remove someone, the clinic’s admin opens Team">
      {!people ? (
        <LoadingRows rows={3} />
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {people.map((p) => {
            const last = lastUse(p, now);
            return (
              <li key={p.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <Initials name={p.name ?? p.email ?? '?'} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold break-words text-[var(--ink)]">{p.name ?? p.email}</p>
                  {p.name && p.email && <p className="text-xs break-all text-[var(--muted)]">{p.email}</p>}
                  <p className="text-xs text-[var(--muted)]">{roleLine(p)}</p>
                </div>
                {last && (
                  <p className="shrink-0 text-right text-xs text-[var(--muted)]">
                    {p.lastActiveAt && 'Last used'}
                    <span className={`block text-sm font-medium ${last.look ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{last.text}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
