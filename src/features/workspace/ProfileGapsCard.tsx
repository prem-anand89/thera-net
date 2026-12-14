import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { repos } from '@/services';
import { therapistProfileGaps, type ProfileGap } from '@/domain/onboarding';

/** AccountMenu listens for this and opens "My account". */
export const OPEN_ACCOUNT_EVENT = 'theranet:open-account';

const LABEL: Record<ProfileGap, string> = {
  signature: 'your signature',
  qualification: 'your qualification',
  registration: 'your registration number',
};
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

/** A quiet nudge for a therapist who skipped parts of their profile. "Not now" hides it for 14 days; it never blocks. */
export function ProfileGapsCard() {
  const clinic = useClinic();
  const { session } = useSession();
  const userId = session?.user?.id;
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const key = `theranet:profile-gaps-snooze:${clinic.id}:${userId ?? ''}`;
  const [snoozed, setSnoozed] = useState(false);
  useEffect(() => {
    try {
      const until = Number(localStorage.getItem(key) ?? 0);
      setSnoozed(until > Date.now());
    } catch {
      setSnoozed(false);
    }
  }, [key]);

  const me = userId ? therapists?.find((t) => t.userId === userId && t.active !== false) : undefined;
  const gaps = therapistProfileGaps(me, clinic);
  if (!me || gaps.length === 0 || snoozed) return null;
  const list = gaps.map((g) => LABEL[g]).join(', ').replace(/, ([^,]*)$/, ' and $1');

  return (
    <div data-testid="profile-gaps-card" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm">
      <p className="min-w-0 flex-1 text-sm text-[var(--ink)]">Add {list}. They print on your clinical notes.</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="min-h-9 px-3 text-sm text-[var(--muted)]"
          onClick={() => {
            try { localStorage.setItem(key, String(Date.now() + SNOOZE_MS)); } catch { /* storage blocked: just hide for now */ }
            setSnoozed(true);
          }}
        >
          Not now
        </button>
        <button
          type="button"
          className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-sm font-semibold text-white"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT))}
        >
          Open My account
        </button>
      </div>
    </div>
  );
}
