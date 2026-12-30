import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { DiscardChangeDialog } from '@/components/SyncBadge';
import { UnsentItem } from '@/components/UnsentItem';
import { db, type OutboxEntry } from '@/lib/db';
import { DownloadUnsyncedButton } from './DownloadUnsyncedButton';
import { signOutSafely } from './signOut';

/** Removed from their only clinic: says so, keeps what was never sent within reach, and does not push a new clinic on them. */
export function RemovedFromClinicScreen({ names, onCreateClinic }: { names: string[]; onCreateClinic: () => void }) {
  const unsent = useLiveQuery(() => db.outbox.filter((e) => Boolean(e.error)).toArray(), []) ?? [];
  const [discarding, setDiscarding] = useState<OutboxEntry | null>(null);
  return (
    <div className="mx-auto my-12 max-w-md space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 max-sm:mx-4">
      <h1 className="font-display text-lg font-semibold text-[var(--ink)]">You no longer have access to {names.join(' and ')}</h1>
      <p className="text-sm text-[var(--ink)]">
        Its records were removed from this device. If this is a mistake, ask the clinic&rsquo;s admin to add you again.
      </p>
      {unsent.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Not sent yet ({unsent.length})</h2>
          <p className="text-sm text-[var(--muted)]">
            These were saved here and never reached the clinic. They stay on this device until you sign out or dismiss them.
          </p>
          <ul className="space-y-2">
            {unsent.map((e) => (
              <UnsentItem key={e.seq} entry={e} onDiscard={() => setDiscarding(e)} />
            ))}
          </ul>
          <DownloadUnsyncedButton />
        </section>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnSecondary} onClick={onCreateClinic}>
          Set up my own clinic
        </button>
        <button type="button" className={btnPrimary} onClick={() => void signOutSafely()}>
          Sign out
        </button>
      </div>
      {discarding && <DiscardChangeDialog entry={discarding} onClose={() => setDiscarding(null)} />}
    </div>
  );
}
