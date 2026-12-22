import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { useClinicRole } from '@/app/useClinicRole';
import { repos } from '@/services';
import { partnerSignatureMissing } from '@/domain/onboarding';

/** AccountMenu listens for this, opens My account and scrolls to the signature section. */
export const OPEN_ACCOUNT_SIGNATURE_EVENT = 'theranet:open-account-signature';

const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Shown only to a partner (an admin who treats patients) when the clinic has partners sign their own bills and this
 * partner has no signature yet: until they add one, their bills carry the clinic signatory. "Later" hides it for 14 days.
 */
export function PartnerSignatureCard() {
  const clinic = useClinic();
  const { session } = useSession();
  const { role } = useClinicRole(clinic.id);
  const userId = session?.user?.id;
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const key = `theranet:partner-signature-snooze:${clinic.id}:${userId ?? ''}`;
  const [snoozed, setSnoozed] = useState(false);
  useEffect(() => {
    try {
      setSnoozed(Number(localStorage.getItem(key) ?? 0) > Date.now());
    } catch {
      setSnoozed(false);
    }
  }, [key]);

  const me = userId ? therapists?.find((t) => t.userId === userId) : undefined;
  if (snoozed || !partnerSignatureMissing(me, clinic, role === 'admin')) return null;

  return (
    <div data-testid="partner-signature-card" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm">
      <p className="min-w-0 basis-full text-sm text-[var(--ink)] tab:basis-0 tab:flex-1">
        Your bills are set to carry your own signature, but you haven&apos;t added one yet. Until you do, they show the clinic signatory.
      </p>
      <div className="ml-auto flex gap-2">
        <button
          type="button"
          className="min-h-11 px-3 text-sm text-[var(--muted)]"
          onClick={() => {
            try { localStorage.setItem(key, String(Date.now() + SNOOZE_MS)); } catch { /* storage blocked: hide for now */ }
            setSnoozed(true);
          }}
        >
          Later
        </button>
        <button
          type="button"
          className="min-h-11 rounded-lg bg-[var(--teal-strong)] px-3 text-sm font-semibold text-white"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_SIGNATURE_EVENT))}
        >
          Add signature
        </button>
      </div>
    </div>
  );
}
